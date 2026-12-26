import { test, expect, Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { mockApi, order, product } from "./fixtures";

const root = "**/api/amazon/listings";
const sku = "SKU/A 1+%&?#";
const listing = {
  sku,
  summaries: [
    {
      asin: "B012345678",
      itemName: "Coffee mug",
      productType: "DRINKING_CUP",
      status: ["DISCOVERABLE"],
      lastUpdatedDate: "2026-12-10T12:00:00Z",
    },
  ],
  issues: [
    {
      severity: "WARNING",
      message: "Review item name",
      code: "NAME",
      attributeNames: ["item_name"],
    },
  ],
  attributes: { item_name: [{ value: "Coffee mug", language_tag: "en_US" }] },
};

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

async function start(page: Page, path = "/listings") {
  await page.goto(path);
  await page.getByLabel("Working account").selectOption("vendor-0");
}

test("only administrators can access Amazon listing and raw order data", async ({
  page,
}) => {
  await mockApi(page, "Agent");
  const calls: string[] = [];
  page.on("request", (req) => {
    if (
      /amazon\/(listings|product-types)|purchase-orders\/amazon/.test(req.url())
    )
      calls.push(req.url());
  });
  await page.goto("/listings");
  await expect(page).toHaveURL(/dashboard$/);
  await expect(page.getByRole("link", { name: "Amazon listings" })).toHaveCount(
    0,
  );
  await start(page, "/purchase-orders");
  await button(page, order.amazonOrderNumber).click();
  await expect(
    page.getByText("Amazon acknowledgment", { exact: true }),
  ).toBeVisible();
  await expect(page.locator("app-amazon-order")).toHaveCount(0);
  await page.goto("/products");
  await button(page, product.title).click();
  await expect(
    page.getByText("Product details", { exact: true }),
  ).toBeVisible();
  await expect(button(page, "View Amazon listing")).toHaveCount(0);
  expect(calls).toEqual([]);
});

test("listing search keeps the submitted filters and token, clears on vendor change", async ({
  page,
}, info) => {
  await mockApi(page);
  const queries: URLSearchParams[] = [];
  const token = "opaque+/=%&";
  await page.route(root + "?**", (route) => {
    const params = new URL(route.request().url()).searchParams;
    queries.push(params);
    return route.fulfill({
      json: {
        items: params.has("pageToken") ? [{ sku: "NEXT" }] : [listing],
        pagination: params.has("pageToken") ? {} : { nextToken: token },
        numberOfResults: 2,
      },
    });
  });
  await start(page);
  await page.getByLabel("Find by").selectOption("ASIN");
  await page
    .getByLabel("Identifiers", { exact: true })
    .fill("B012345678, B012345679");
  await page.getByText("Filters, sorting and result sections").click();
  await page.getByLabel("Issue severity").selectOption("WARNING");
  await page.getByLabel("Visibility").selectOption("without");
  await page.getByLabel("Created after").fill("2026-10-10T16:30");
  await page.getByLabel("Created before").fill("2026-10-09T16:30");
  await page.getByLabel("Results per page").fill("20");
  await page.getByLabel("Procurement").check();
  await button(page, "Apply filters").click();
  await expect(page.getByRole("alert")).toContainText("date range");
  expect(queries).toEqual([]);
  await page.getByLabel("Created before").fill("2026-10-11T16:30");
  await button(page, "Apply filters").click();
  await expect(button(page, sku)).toBeVisible();
  expect(Object.fromEntries(queries[0])).toMatchObject({
    identifiersType: "ASIN",
    identifiers: "B012345678,B012345679",
    accountId: "vendor-0",
    pageSize: "20",
    withIssueSeverity: "WARNING",
    withoutStatus: "DISCOVERABLE",
  });
  expect(queries[0].get("createdAfter")).toMatch(/Z$/);
  expect(queries[0].get("includedData")).toContain("procurement");
  await page.getByText("Filters, sorting and result sections").click();
  await page.screenshot({ path: info.outputPath("listings.png") });
  await page.getByLabel("Identifiers", { exact: true }).fill("NEW");
  await button(page, "Next").click();
  await expect(button(page, "NEXT")).toBeVisible();
  expect(queries[1].get("pageToken")).toBe(token);
  expect(queries[1].get("identifiers")).toBe(queries[0].get("identifiers"));
  await button(page, "Previous").click();
  await expect(button(page, sku)).toBeVisible();
  expect(queries[2].has("pageToken")).toBe(false);
  await page.getByLabel("Working account").selectOption("vendor-1");
  await expect(button(page, sku)).toHaveCount(0);
  await expect(page.getByLabel("Identifiers", { exact: true })).toHaveValue("");
});

test("SKU lookup and attribute patches preserve reserved characters, require an unchanged valid preview", async ({
  page,
}) => {
  await mockApi(page);
  const writes: boolean[] = [];
  await page.route(root + "/item?**", (route) => {
    const req = route.request();
    const params = new URL(req.url()).searchParams;
    expect(params.get("sku")).toBe(sku);
    expect(params.get("accountId")).toBe("vendor-0");
    if (req.method() === "GET") {
      expect(params.get("includedData")).toContain("attributes");
      return route.fulfill({ json: listing });
    }
    expect(req.method()).toBe("PATCH");
    const preview = params.get("validationPreview") === "true";
    writes.push(preview);
    expect(req.postDataJSON()).toEqual({
      productType: "DRINKING_CUP",
      patches: [
        {
          op: "replace",
          path: "/attributes/item_name",
          value: [{ value: "Blue mug", language_tag: "en_US" }],
        },
      ],
    });
    return route.fulfill({
      json: {
        sku,
        status: preview ? "VALID" : "ACCEPTED",
        issues: [],
        submissionId: "PATCH-1",
      },
    });
  });
  await start(page);
  await page.getByLabel("Identifiers", { exact: true }).fill(sku);
  await button(page, "Open exact SKU").click();
  await expect(page.locator("app-listing-issues")).toContainText(
    "Review item name",
  );
  await button(page, "Edit item_name").click();
  const field = page.getByLabel("Value (JSON)", { exact: false });
  await expect(field).toHaveValue(/Coffee mug/);
  await page.getByLabel("item_name text en_US").fill("Blue mug");
  await button(page, "Validate preview").click();
  await expect(button(page, "Publish to Amazon")).toBeVisible();
  await page.getByLabel("Attribute name").fill("item_name/0");
  await expect(button(page, "Publish to Amazon")).toHaveCount(0);
  await button(page, "Validate preview").click();
  await expect(page.getByRole("alert")).toContainText("top-level");
  await page.getByLabel("Attribute name").fill("item_name");
  await expect(field).toHaveValue(/Coffee mug/);
  await field.fill('[{"value":"Blue mug","language_tag":"en_US"}]');
  await button(page, "Validate preview").click();
  await button(page, "Publish to Amazon").click();
  expect(writes).toEqual([true, true]);
  await button(page, "Confirm publish").click();
  await expect(page.getByText("ACCEPTED", { exact: true })).toBeVisible();
  await expect(button(page, "Confirm publish")).toHaveCount(0);
  expect(writes).toEqual([true, true, false]);
});

test("product type definition feeds a full submission, rejects invalid drafts and clears on account change", async ({
  page,
}, info) => {
  await mockApi(page);
  await page.route("**/api/amazon/product-types?**", (route) => {
    const params = new URL(route.request().url()).searchParams;
    expect(params.get("itemName")).toBe("Ceramic mug");
    expect(params.has("keywords")).toBe(false);
    expect(params.get("accountId")).toBe("vendor-0");
    return route.fulfill({
      json: {
        productTypes: [{ name: "DRINKING_CUP", displayName: "Drinking cup" }],
      },
    });
  });
  await page.route("**/api/amazon/product-types/DRINKING_CUP?**", (route) => {
    expect(
      Object.fromEntries(new URL(route.request().url()).searchParams),
    ).toMatchObject({
      accountId: "vendor-0",
      parentageLevel: "CHILD",
      requirements: "LISTING_PRODUCT_ONLY",
      requirementsEnforced: "ENFORCED",
    });
    return route.fulfill({
      json: {
        productType: "DRINKING_CUP",
        schema: { link: { resource: "https://example.test/schema" } },
        propertyGroups: {
          identity: { title: "Identity", propertyNames: ["item_name"] },
        },
      },
    });
  });
  const writes: string[] = [];
  await page.route(root + "/item?**", (route) => {
    const req = route.request();
    const params = new URL(req.url()).searchParams;
    writes.push(params.get("validationPreview")!);
    expect(req.method()).toBe("PUT");
    expect(params.get("sku")).toBe(sku);
    expect(req.postDataJSON()).toEqual({
      productType: "DRINKING_CUP",
      requirements: "LISTING_PRODUCT_ONLY",
      attributes: {
        item_name: [
          {
            value: "Coffee mug",
            language_tag: "en_US",
            marketplace_id: "test-market",
          },
        ],
      },
    });
    return route.fulfill({
      json:
        writes.length === 1
          ? {
              status: "INVALID",
              issues: [
                {
                  code: "812",
                  severity: "ERROR",
                  message: "Check your attribute",
                },
              ],
            }
          : { status: "ACCEPTED", submissionId: "PUT-1" },
    });
  });
  await start(page);
  await button(page, "Product types").click();
  await page.getByLabel("Search types by").selectOption("itemName");
  await page.getByLabel("Item name", { exact: true }).fill("Ceramic mug");
  await page
    .getByLabel("Definition requirements")
    .selectOption("LISTING_PRODUCT_ONLY");
  await page.getByText("Language, version and parentage").click();
  await page.getByLabel("Parentage level").selectOption("CHILD");
  await button(page, "Find product types").click();
  await page.getByRole("button", { name: /Drinking cup/ }).click();
  await expect(page.getByRole("link", { name: "Open schema" })).toHaveAttribute(
    "href",
    "https://example.test/schema",
  );
  await button(page, "Create listing with this type").click();
  const editor = page.locator("app-listing-editor");
  await expect(editor.getByLabel("Product type", { exact: true })).toHaveValue(
    "DRINKING_CUP",
  );
  await page.getByLabel("Vendor SKU").fill(sku);
  await page.getByText("Add a text attribute", { exact: true }).click();
  await page.getByLabel("Attribute name", { exact: true }).fill("item_name");
  await page.getByLabel("Text value", { exact: true }).fill("Coffee mug");
  await page.getByLabel("Language tag (optional)").fill("en_US");
  await button(page, "Add to attributes").click();
  await expect(page.getByLabel("Attributes (JSON object)")).toHaveValue(
    /Coffee mug/,
  );
  await button(page, "Validate preview").click();
  await expect(page.getByText(/Check your attribute/)).toBeVisible();
  await expect(button(page, "Publish to Amazon")).toHaveCount(0);
  await button(page, "Validate preview").click();
  await button(page, "Publish to Amazon").click();
  await expect(page.getByText(/Omitted attributes/)).toBeVisible();
  await page.screenshot({ path: info.outputPath("listing-editor.png") });
  await button(page, "Confirm publish").click();
  await expect(page.getByText(/accepted the submission/)).toBeVisible();
  expect(writes).toEqual(["true", "true", "false"]);
  await page.getByLabel("Working account").selectOption("vendor-1");
  await expect(editor).toHaveCount(0);
  await expect(page.getByText("PUT-1", { exact: false })).toHaveCount(0);
});

test("products open the correct account and DELETE requires explicit confirmation", async ({
  page,
}) => {
  await mockApi(page);
  const methods: string[] = [];
  await page.route(root + "/item?**", (route) => {
    const req = route.request();
    methods.push(req.method());
    const params = new URL(req.url()).searchParams;
    expect(params.get("accountId")).toBe(product.vendorAccountId);
    expect(params.get("sku")).toBe(product.sku);
    return route.fulfill({
      json:
        req.method() === "GET"
          ? { ...listing, sku: product.sku }
          : { status: "ACCEPTED" },
    });
  });
  await page.goto("/products");
  await button(page, product.title).click();
  await button(page, "View Amazon listing").click();
  await expect(page).toHaveURL(/\/listings$/);
  await expect(page.getByLabel("Working account")).toHaveValue(
    product.vendorAccountId,
  );
  await button(page, "Replace listing").click();
  await expect(page.getByLabel("Attributes (JSON object)")).toHaveValue(
    /Coffee mug/,
  );
  await button(page, "Cancel edit").click();
  await button(page, "Delete listing").click();
  await button(page, "Keep listing").click();
  expect(methods).toEqual(["GET"]);
  await button(page, "Delete listing").click();
  await button(page, "Confirm delete listing").click();
  await expect(page.getByText(/accepted the submission/)).toBeVisible();
  expect(methods).toEqual(["GET", "DELETE"]);
});

test("permission errors are readable and listing controls fit a phone", async ({
  page,
}, info) => {
  await mockApi(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route(root + "?**", (route) =>
    route.fulfill({ status: 403, json: { code: "MissingAmazonPermissions" } }),
  );
  await start(page);
  await button(page, "Search listings").click();
  await expect(page.getByRole("alert")).toContainText(
    "Amazon connection needs permission",
  );
  await page.getByText("Filters, sorting and result sections").click();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await button(page, "New listing").click();
  await page.getByText("Find a product type and check its schema").click();
  await expect(button(page, "Find product types")).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: info.outputPath("listing-mobile.png"),
    fullPage: true,
  });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  const report = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(
    report.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
  ).toEqual([]);
});

test("live order data and status use an 8-character order number and the selected vendor", async ({
  page,
}) => {
  await mockApi(page);
  const calls: string[] = [];
  await page.route("**/api/purchase-orders/amazon/**", (route) => {
    const url = new URL(route.request().url());
    expect(url.searchParams.get("vendorAccountId")).toBe("vendor-0");
    calls.push(url.pathname);
    const purchaseOrderNumber = "ORDER001";
    return route.fulfill({
      json: url.pathname.endsWith("/status")
        ? {
            ordersStatus: [
              {
                purchaseOrderNumber,
                itemStatus: [
                  {
                    itemSequenceNumber: "1",
                    acknowledgementStatus: { confirmationStatus: "Confirmed" },
                  },
                ],
              },
            ],
          }
        : { purchaseOrderNumber, purchaseOrderState: "Acknowledged" },
    });
  });
  await start(page, "/purchase-orders");
  await page.getByText("Look up a live Amazon order").click();
  const input = page.getByLabel("Amazon purchase order number");
  await input.fill("BAD");
  await expect(button(page, "Get live order")).toBeDisabled();
  await input.fill("ORDER001");
  await button(page, "Get live order").click();
  await expect(page.locator("app-amazon-order dd").first()).toHaveText(
    "Acknowledged",
  );
  await button(page, "Get live status").click();
  await expect(page.getByText("Confirmed", { exact: true })).toBeVisible();
  expect(calls).toEqual([
    "/api/purchase-orders/amazon/ORDER001",
    "/api/purchase-orders/amazon/ORDER001/status",
  ]);
  await page.getByLabel("Working account").selectOption("vendor-2");
  await expect(input).toHaveValue("");
  await expect(page.getByText("Confirmed", { exact: true })).toHaveCount(0);
});

test("storefront rechecks honor the server delay, match ASINs and stop on completion", async ({
  page,
}) => {
  await mockApi(page);
  await page.clock.install();
  const id = "3025b973-c668-49d4-9b20-de1c8faeaa08";
  const statusUrl = "/api/amazon/catalog/live-price-retries/" + id;
  const asin = "B012345678";
  const price = { status: "AccessBlocked", retryAtUtc: "2026-12-01T10:00:00Z" };
  let polls = 0;
  await page.route("**/api/amazon/catalog/search?**", (r) =>
    r.fulfill({
      json: {
        items: [
          { asin: "B012345679", livePrice: { status: "Unavailable" } },
          { asin, livePrice: price },
        ],
        livePriceRetry: { id, statusUrl, pollAfterSeconds: 5 },
      },
    }),
  );
  await page.route("**" + statusUrl, (route) => {
    const isComplete = ++polls === 2;
    return route.fulfill({
      json: {
        id,
        isComplete,
        pollAfterSeconds: 6,
        items: [
          {
            asin,
            isPending: !isComplete,
            livePrice: isComplete
              ? { status: "Available", amount: 140, currency: "EGP" }
              : price,
          },
        ],
      },
    });
  });
  await start(page, "/asin-imports");
  await button(page, "Browse Amazon catalog").click();
  await page.locator("app-catalog-browser input[name=query]").fill("mug");
  await page.getByLabel("Include live storefront prices").check();
  await button(page, "Find products").click();
  await expect(page.getByText(/Retry after/)).toBeVisible();
  await page.clock.runFor(3000);
  expect(polls).toBe(0);
  await page.clock.runFor(2500);
  await expect.poll(() => polls).toBe(1);
  await page.clock.runFor(3000);
  expect(polls).toBe(1);
  await page.clock.runFor(4000);
  await expect(page.getByRole("row").filter({ hasText: asin })).toContainText(
    "140.00",
  );
  await expect(page.getByText("No offer available")).toBeVisible();
  await expect(page.getByText(/Rechecking missing/)).toHaveCount(0);
  await page.clock.runFor(20000);
  expect(polls).toBe(2);
});
