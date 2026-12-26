import { test, expect, Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { mockApi, user, vendors } from "./fixtures";

const asin = "B012345678",
  other = "B000000002";
const reportDate = "2026-11-25";
const account = "/api/vendor-accounts/vendor-0";
const finance = "/api/vendor/invoices";
const doc = {
  id: "INV-7",
  invoiceType: "CreditNote",
  date: "2026-11-21T00:00:00Z",
  invoiceTotal: { amount: "10.00", currencyCode: "EGP" },
};
async function selectAccount(page: Page, path: string) {
  await page.goto(path);
  await page.getByLabel("Working account").selectOption("vendor-0");
}
async function openFinance(page: Page) {
  await page.route("**" + finance + "/history?**", (r) =>
    r.fulfill({ json: [] }),
  );
  await selectAccount(page, "/bulk-invoices");
  await page
    .getByRole("button", { name: "Amazon finance", exact: true })
    .click();
}

test("agents see grant-specific workflows and catalog defaults to the assigned store", async ({
  page,
}) => {
  await mockApi(page, "Agent");
  await page.route("**/api/vendor-accounts/assigned", (r) =>
    r.fulfill({
      json: [
        {
          id: "vendor-0",
          name: "Assigned catalog",
          catalogAccess: true,
          invoiceAccess: false,
        },
        {
          id: "vendor-1",
          name: "Assigned invoices",
          catalogAccess: false,
          invoiceAccess: true,
        },
      ],
    }),
  );
  await page.route("**/api/amazon/catalog/search?**", (r) => {
    const params = new URL(r.request().url()).searchParams;
    expect(params.get("accountId")).toBe("vendor-0");
    expect(params.has("marketplace")).toBe(false);
    return r.fulfill({
      json: {
        isSandbox: false,
        items: [
          {
            asin,
            title: "Serving plate",
            livePrice: {
              status: "Available",
              amount: 25,
              currency: "EGP",
              offerType: "OtherOffer",
            },
          },
        ],
      },
    });
  });
  await selectAccount(page, "/asin-imports");
  await page.getByRole("button", { name: "Browse Amazon catalog" }).click();
  const catalog = page.locator("app-catalog-browser");
  await catalog.locator("input:not([type=checkbox])").fill("plate");
  await catalog.locator("input[type=checkbox]").check();
  await catalog.locator("button[type=submit]").click();
  await expect(page.getByText("Other offer", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Bulk invoices" }).click();
  await expect(page.locator("#invoice-account option")).toHaveCount(2);
  await expect(
    page.getByRole("heading", { name: "New invoice batch" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Amazon connection" }),
  ).toHaveCount(0);
});

test("administrators grant access from an agent profile without reselecting the member", async ({
  page,
}) => {
  await mockApi(page);
  const agent = { ...user, id: "agent-9", username: "Salma", role: "Agent" };
  await page.route("**/api/auth/users", (r) => r.fulfill({ json: [agent] }));
  await page.route("**/api/auth/users/agent-9", (r) =>
    r.fulfill({ json: agent }),
  );
  const actions: string[] = [];
  await page.route(
    "**/api/vendor-accounts/vendor-0/catalog-access/agent-9",
    (r) => {
      actions.push(r.request().method());
      return r.fulfill({ status: 204 });
    },
  );
  await page.goto("/employees");
  await page.getByRole("button", { name: "Salma", exact: true }).click();
  await page
    .getByLabel("Manage permissions for account")
    .selectOption("vendor-0");
  await page.getByText("Manage catalog access", { exact: true }).click();
  await page.getByRole("button", { name: "Grant access" }).click();
  await expect(page.getByText("Access granted to Salma.")).toBeVisible();
  await page.getByRole("button", { name: "Revoke access" }).click();
  expect(actions).toEqual(["PUT"]);
  await page.getByRole("button", { name: "Confirm revoke" }).click();
  await expect(page.getByText("Access revoked for Salma.")).toBeVisible();
  expect(actions).toEqual(["PUT", "DELETE"]);
});

test("switching the working account clears a staged workbook before it can be submitted", async ({
  page,
}) => {
  await mockApi(page);
  await selectAccount(page, "/asin-imports");
  const file = page.getByLabel("ASIN workbook (.xlsx)");
  await file.setInputFiles({
    name: "draft.xlsx",
    mimeType: "application/octet-stream",
    buffer: Buffer.from("test workbook"),
  });
  const start = page.getByRole("button", { name: "Start import" });
  await expect(start).toBeEnabled();
  await page.getByLabel("Working account").selectOption("vendor-1");
  await expect(file).toHaveValue("");
  await expect(start).toBeDisabled();
});

test("changing a password signs out only after the server confirms the change", async ({
  page,
}) => {
  await mockApi(page);
  let calls = 0;
  await page.route("**/api/auth/change-password", (r) => {
    expect(r.request().postDataJSON()).toEqual({
      currentPassword: "old-test-password",
      newPassword: "new-test-password",
    });
    return ++calls === 1
      ? r.fulfill({
          status: 400,
          json: { message: "Current password is incorrect." },
        })
      : r.fulfill({ status: 204 });
  });
  await page.goto("/my-account");
  await page.getByLabel("Current password").fill("old-test-password");
  await page
    .getByLabel("New password", { exact: true })
    .fill("new-test-password");
  const change = page.getByRole("button", { name: "Change password" });
  await expect(change).toBeDisabled();
  await page.getByLabel("Confirm new password").fill("new-test-password");
  await change.click();
  await expect(page.getByRole("alert")).toContainText(
    "Current password is incorrect.",
  );
  await change.click();
  await expect(page).toHaveURL(/\/login\?passwordChanged=1/);
  await expect(page.getByRole("status")).toContainText("Password changed");
});

test("sales alerts preserve units and currency, filter by ASIN, and let administrators pause a cost", async ({
  page,
}) => {
  await mockApi(page);
  const root = "**" + account + "/sales-alerts";
  let enabled = true;
  let writes = 0;
  await page.route(root + "/status", (r) =>
    r.fulfill({
      json: { enabled, lastCheckedHourUtc: "2026-12-01T00:00:00Z" },
    }),
  );
  await page.route(root + "?**", (r) =>
    r.fulfill({
      json: {
        hasMore: false,
        items: new URL(r.request().url()).searchParams.has("asin")
          ? []
          : [
              {
                asin,
                hourStartUtc: "2026-12-01T00:00:00Z",
                orderedUnits: 2,
                orderedRevenue: 18,
                averageSalePrice: 9,
                unitCost: 12,
                currency: "EGP",
              },
            ],
      },
    }),
  );
  await page.route(root + "/costs?**", (r) =>
    r.fulfill({
      json: [
        {
          asin,
          unitCost: 12,
          currency: "EGP",
          enabled,
          effectiveFromHourUtc: "2026-11-01T00:00:00Z",
        },
      ],
    }),
  );
  await page.route(root + "/costs/" + asin, (r) => {
    expect(r.request().method()).toBe("PUT");
    expect(r.request().postDataJSON()).toEqual({
      unitCost: 12,
      currency: "EGP",
      enabled: false,
    });
    enabled = false;
    writes++;
    return r.fulfill({
      json: { asin, enabled, currency: "EGP", unitCost: 12 },
    });
  });
  await selectAccount(page, "/sales-alerts");
  await expect(
    page.getByRole("region", { name: "Below-cost sales" }),
  ).toContainText("9.00 EGP");
  await page.getByRole("button", { name: "Edit " + asin }).click();
  await page.getByLabel("Monitor this ASIN").uncheck();
  await page.getByRole("button", { name: "Save unit cost" }).click();
  await expect(
    page.getByRole("region", { name: "Configured unit costs" }),
  ).toContainText("Paused");
  await page.getByLabel("Filter by ASIN").fill(other);
  await page.getByRole("button", { name: "Apply filter" }).click();
  await expect(
    page.getByText("No below-cost sales for this ASIN on this page."),
  ).toBeVisible();
  expect(writes).toBe(1);
  expect(
    (await new AxeBuilder({ page }).include("main").analyze()).violations,
  ).toEqual([]);
});

test("warehouse report waits for Amazon and distinguishes zero from missing stock", async ({
  page,
}) => {
  await mockApi(page);
  const root = "**" + account + "/inventory/reports";
  const report = { reportId: "r1", reportDate, processingStatus: "DONE" };
  await page.route(root, (r) =>
    r.fulfill({
      status: 202,
      json: { ...report, processingStatus: "IN_QUEUE", pollAfterSeconds: 1 },
    }),
  );
  await page.route(root + "/r1", (r) => r.fulfill({ json: report }));
  await page.route(root + "/r1/compare", (r) => {
    expect(r.request().postDataJSON()).toEqual({
      items: [
        { asin, warehouseUnits: 0 },
        { asin: other, warehouseUnits: 10 },
      ],
    });
    return r.fulfill({
      json: {
        report,
        items: [
          {
            asin,
            warehouseUnits: 0,
            amazonSellableUnits: 0,
            warehouseMinusAmazonUnits: 0,
            status: "Match",
          },
          { asin: other, warehouseUnits: 10, status: "MissingAmazonData" },
        ],
      },
    });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await selectAccount(page, "/inventory");
  await page
    .getByRole("button", { name: "Request report", exact: true })
    .click();
  await page
    .getByLabel("ASIN and warehouse units")
    .fill(asin + ",0\n" + other + ",10");
  await page.getByRole("button", { name: "Compare counts" }).click();
  const result = page.getByRole("region", { name: "Warehouse comparison" });
  await expect(
    result
      .getByRole("row")
      .nth(1)
      .getByRole("cell", { name: "0", exact: true }),
  ).toHaveCount(3);
  await expect(result).toContainText("Missing Amazon data");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(
    (await new AxeBuilder({ page }).include("main").analyze()).violations,
  ).toEqual([]);
});

test("marketplace comparison retries just the failed report and polls the same references", async ({
  page,
}) => {
  await mockApi(page, "Agent");
  const root = "**/api/amazon/inventory/marketplace-comparisons";
  let checks = 0;
  const refs = [
    { accountId: "vendor-0", reportId: "rEG" },
    { accountId: "vendor-1", reportId: "rSA" },
  ];
  await page.route(root + "/reports", (r) => {
    expect(r.request().postDataJSON()).toEqual({
      accountIds: ["vendor-0", "vendor-1"],
    });
    return r.fulfill({
      json: {
        reportDate,
        marketplaces: [
          refs[0],
          {
            accountId: "vendor-1",
            error: { code: "AmazonTimeout", detail: "Try again" },
          },
        ],
      },
    });
  });
  await page.route(
    "**/api/vendor-accounts/vendor-1/inventory/reports?**",
    (r) => {
      expect(new URL(r.request().url()).searchParams.get("date")).toBe(
        reportDate,
      );
      return r.fulfill({
        json: { reportId: "rSA", reportDate, processingStatus: "IN_QUEUE" },
      });
    },
  );
  await page.route(root, (r) => {
    expect(r.request().postDataJSON()).toEqual({
      reportDate,
      reports: refs,
      asins: [asin],
    });
    return ++checks === 1
      ? r.fulfill({
          status: 202,
          json: { reportDate, marketplaces: refs, pollAfterSeconds: 1 },
        })
      : r.fulfill({
          json: {
            reportDate,
            marketplaces: refs,
            items: [
              {
                asin,
                stockSpreadUnits: 7,
                marketplaces: [
                  {
                    accountId: "vendor-0",
                    status: "Reported",
                    amazonSellableUnits: -2,
                  },
                  {
                    accountId: "vendor-1",
                    status: "Reported",
                    amazonSellableUnits: 5,
                  },
                ],
              },
            ],
          },
        });
  });
  await selectAccount(page, "/inventory");
  await page.getByRole("button", { name: "Across marketplaces" }).click();
  await page
    .getByRole("checkbox", { name: "Nile Home Essentials", exact: true })
    .check();
  await page
    .getByRole("button", { name: "Request marketplace reports" })
    .click();
  await page
    .getByRole("button", { name: "Retry Nile Home Essentials" })
    .click();
  await page.getByLabel("ASINs", { exact: true }).fill(asin);
  await page.getByRole("button", { name: "Compare marketplace stock" }).click();
  await expect(
    page.getByRole("region", { name: "Marketplace comparison" }),
  ).toContainText("-2");
  expect(checks).toBe(2);
});

test("syncing the next purchase order page repeats the Amazon time window", async ({
  page,
}) => {
  await mockApi(page);
  const window = {
    from: "2026-11-25T12:00:00Z",
    to: "2026-11-26T12:00:00Z",
    changed: true,
  };
  let count = 0;
  await page.route("**/api/purchase-orders/sync", (r) => {
    expect(r.request().postDataJSON()).toEqual(
      count
        ? { vendorAccountId: "vendor-0", ...window, nextToken: "p+2" }
        : { vendorAccountId: "vendor-0", changed: true },
    );
    return r.fulfill({
      json: {
        ...window,
        imported: 1,
        nextToken: ++count === 1 ? "p+2" : undefined,
      },
    });
  });
  await selectAccount(page, "/purchase-orders");
  await page.getByRole("button", { name: "Sync from Amazon" }).click();
  await page
    .getByLabel("Search Amazon by")
    .selectOption({ label: "Last change" });
  await page.getByRole("button", { name: "Sync orders", exact: true }).click();
  await page.getByRole("button", { name: "Sync next page" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Sync complete" }),
  ).toContainText("2 orders imported");
});

test("retail credit notes retain validation issues and link corrections to the prior submission", async ({
  page,
}) => {
  await mockApi(page);
  const valid = {
    inputNumber: 1,
    invoiceNumber: "INV-7",
    isValid: true,
    errors: [],
  };
  await page.route("**" + finance + "/history?**", (r) =>
    r.fulfill({ json: [] }),
  );
  await page.route("**" + finance + "/submit", (r) => {
    expect(r.request().postDataJSON()).toEqual({
      vendorAccountId: "vendor-0",
      invoices: [doc],
    });
    return r.fulfill({
      status: 202,
      json: { submissionId: "prior", queuedCount: 1, results: [valid] },
    });
  });
  await page.route("**" + finance + "/bulk/prior", (r) =>
    r.fulfill({
      json: {
        status: {
          submission: {
            submissionId: "prior",
            vendorAccountId: "vendor-0",
            workflow: "RetailProcurement",
            invoiceCount: 1,
            isSandbox: true,
            requestsByStatus: { ValidationFailed: 1 },
          },
          requests: [
            {
              requestId: "r",
              status: "ValidationFailed",
              invoiceNumbers: ["INV-7"],
              submittedAtUtc: "2026-11-25T00:00:00Z",
              submitAttempts: [],
            },
          ],
        },
        results: [valid],
        invoices: [doc],
      },
    }),
  );
  const revised = {
    ...doc,
    invoiceTotal: { amount: "8.00", currencyCode: "EGP" },
  };
  await page.route("**" + finance + "/corrections", (r) => {
    expect(r.request().postDataJSON()).toEqual({
      vendorAccountId: "vendor-0",
      previousSubmissionId: "prior",
      invoice: revised,
    });
    return r.fulfill({
      status: 422,
      json: {
        queuedCount: 0,
        results: [
          {
            ...valid,
            isValid: false,
            errors: [{ path: "invoiceTotal", message: "Totals must balance." }],
          },
        ],
      },
    });
  });
  await selectAccount(page, "/bulk-invoices");
  await page
    .getByLabel("Submission workflow")
    .selectOption("RetailProcurement");
  await page.getByLabel("Retail invoice JSON").fill(JSON.stringify([doc]));
  await page.getByRole("button", { name: "Review documents" }).click();
  await page.getByRole("button", { name: "Queue retail documents" }).click();
  await page.getByRole("link", { name: "View submission" }).click();
  await page.getByRole("button", { name: "Correct INV-7" }).click();
  await page.getByLabel("Corrected invoice JSON").fill(JSON.stringify(revised));
  await page.getByRole("button", { name: "Review documents" }).click();
  await page.getByRole("button", { name: "Queue correction" }).click();
  await expect(
    page.getByRole("region", { name: "Invoice validation issues" }),
  ).toContainText("Totals must balance.");
});

test("a retail export can be reviewed and only the skipped documents reopened for editing", async ({
  page,
}) => {
  await mockApi(page);
  const second = { ...doc, id: "INV-8" };
  const docs = [doc, second];
  await page.route("**" + finance + "/history?**", (r) =>
    r.fulfill({ json: [] }),
  );
  await page.route("**" + finance + "/submit", (r) => {
    expect(r.request().postDataJSON().invoices).toEqual(docs);
    return r.fulfill({
      status: 202,
      json: {
        submissionId: "partial",
        queuedCount: 1,
        results: [
          { inputNumber: 1, invoiceNumber: doc.id, isValid: true, errors: [] },
          {
            inputNumber: 2,
            invoiceNumber: second.id,
            isValid: false,
            errors: [{ path: "invoiceTotal", message: "Check the total." }],
          },
        ],
      },
    });
  });
  await selectAccount(page, "/bulk-invoices");
  await page
    .getByLabel("Submission workflow")
    .selectOption("RetailProcurement");
  await page.getByLabel("Load a retail JSON file").setInputFiles({
    name: "export.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ invoices: docs })),
  });
  await expect(
    page.getByRole("region", { name: "Documents to submit" }),
  ).toContainText(second.id);
  await page.getByRole("button", { name: "Queue retail documents" }).click();
  await expect(
    page.getByRole("region", { name: "Invoice validation issues" }),
  ).toContainText("Check the total.");
  await page.getByRole("button", { name: "Edit skipped documents" }).click();
  expect(
    JSON.parse(await page.getByLabel("Retail invoice JSON").inputValue()),
  ).toEqual([second]);
});

test("finance follows empty deduction pages and retains the shipment window for missing alerts", async ({
  page,
}) => {
  await mockApi(page);
  let deductions = 0,
    shipments = 0;
  const start = "2026-11-01T00:00:00Z",
    end = "2026-11-21T00:00:00Z";
  await page.route("**" + finance + "/deductions?**", (r) => {
    const query = new URL(r.request().url()).searchParams;
    if (++deductions === 2) {
      expect(query.get("paymentId")).toBe("p/1");
      expect(query.get("lineItemToken")).toBe("line+2");
      expect(query.get("startDate")).toBe(start);
      expect(query.get("endDate")).toBe(end);
    }
    return r.fulfill({
      json: {
        startDate: start,
        endDate: end,
        deductions:
          deductions === 1
            ? []
            : [
                {
                  invoiceNumber: "I-7",
                  totalAmount: { currencyAmount: -15, currencyCode: "EGP" },
                  termsDiscounts: [],
                },
              ],
        next:
          deductions === 1
            ? { paymentId: "p/1", lineItemToken: "line+2" }
            : undefined,
      },
    });
  });
  await page.route("**" + finance + "/missing-alerts?**", (r) => {
    const query = new URL(r.request().url()).searchParams;
    if (++shipments === 2) {
      expect(query.get("shippedAfter")).toBe(start);
      expect(query.get("shippedBefore")).toBe(end);
      expect(query.get("nextToken")).toBe("ship&2");
    }
    expect(query.get("graceDays")).toBe("5");
    return r.fulfill({
      json: {
        shippedAfter: start,
        shippedBefore: end,
        graceDays: 5,
        checkedAt: end,
        alerts:
          shipments === 1
            ? []
            : [
                {
                  purchaseOrderNumber: "PO-1",
                  shipmentIdentifier: "S-1",
                  shippedAt: end,
                  reason: "OnlyRejectedInvoices",
                },
              ],
        nextToken: shipments === 1 ? "ship&2" : undefined,
      },
    });
  });
  await openFinance(page);
  await page.getByLabel("Finance view").selectOption("deductions");
  await page.getByRole("button", { name: "Search Amazon" }).click();
  await page.getByRole("button", { name: "Next page" }).click();
  await expect(page.getByRole("region", { name: "Deductions" })).toContainText(
    "-15.00 EGP",
  );
  await page.getByLabel("Finance view").selectOption("missing");
  await page.getByLabel("Grace period in days").fill("5");
  await page.getByRole("button", { name: "Check shipped orders" }).click();
  await page.getByRole("button", { name: "Next page" }).click();
  await expect(
    page.getByRole("region", { name: "Missing invoice alerts" }),
  ).toContainText("Only rejected invoices");
});

test("Amazon invoice details, remittances, customer PDFs and transaction lookups use the selected profile", async ({
  page,
}) => {
  await mockApi(page);
  await page.route("**/api/vendor-accounts", (r) =>
    r.fulfill({ json: [{ ...vendors[0], marketplaceId: "A21TJRUUN4KGV" }] }),
  );
  await page.route("**" + finance + "/amazon/history?**", (r) =>
    r.fulfill({
      json: {
        invoices: [
          {
            invoiceIdentifier: "id+1",
            invoiceNumber: "I-7",
            status: "PAID",
            invoiceType: "Invoice",
            issueDate: reportDate,
            amount: { currencyAmount: 15, currencyCode: "INR" },
            purchaseOrderNumbers: [],
            shipmentIdentifiers: [],
          },
        ],
      },
    }),
  );
  await page.route("**" + finance + "/amazon/detail?**", (r) => {
    const q = new URL(r.request().url()).searchParams;
    expect(q.get("invoiceIdentifier")).toBe("id+1");
    expect(q.get("vendorAccountId")).toBe("vendor-0");
    return r.fulfill({
      json: {
        amazonResponse: {
          invoiceHeader: { invoiceNumber: "I-7" },
          invoiceItems: [
            {
              description: q.has("nextTokenForLineItems")
                ? "Second line"
                : "First line",
            },
          ],
          nextTokenForLineItems: q.has("nextTokenForLineItems") ? null : "more",
        },
      },
    });
  });
  await page.route("**" + finance + "/remittances?**", (r) =>
    r.fulfill({
      json: {
        amazonResponse: {
          remittances: [
            {
              uniquePaymentId: "pay-1",
              paymentNumber: "PAY01",
              remittanceStatus: "PAID",
            },
          ],
        },
      },
    }),
  );
  await page.route("**" + finance + "/remittances/pay-1?**", (r) =>
    r.fulfill({
      json: {
        amazonResponse: {
          remittanceHeader: { paymentNumber: "PAY01" },
          remittanceItems: [{ invoiceNumber: "REC01" }],
        },
      },
    }),
  );
  await page.route(
    "**" + finance + "/direct-fulfillment/customer-invoices/PO1?**",
    (r) =>
      r.fulfill({
        json: {
          amazonResponse: { purchaseOrderNumber: "PO1", content: "JVBERi0=" },
        },
      }),
  );
  await page.route("**" + finance + "/transactions/TX1?**", (r) => {
    expect(new URL(r.request().url()).searchParams.get("workflow")).toBe(
      "RetailProcurement",
    );
    return r.fulfill({
      json: { transactionId: "TX1", transactionStatus: "Success" },
    });
  });
  await openFinance(page);
  await page.getByRole("button", { name: "Search Amazon" }).click();
  await page.getByRole("button", { name: "I-7" }).click();
  await page.getByRole("button", { name: "Next line items" }).click();
  await expect(
    page.locator("summary").filter({ hasText: "Second line" }),
  ).toBeVisible();
  await page.getByLabel("Finance view").selectOption("remittances");
  await page.getByRole("button", { name: "Search Amazon" }).click();
  await page.getByRole("button", { name: "PAY01" }).click();
  await expect(
    page.locator("summary").filter({ hasText: "REC01" }),
  ).toBeVisible();
  await page.getByLabel("Finance view").selectOption("customers");
  await page.getByLabel("Purchase order number (optional)").fill("PO1");
  await page.getByRole("button", { name: "Search Amazon" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PDF" }).click();
  expect((await download).suggestedFilename()).toBe("invoice-PO1.pdf");
  await page.getByLabel("Finance view").selectOption("transactions");
  await page.getByLabel("Transaction ID").fill("TX1");
  await page.getByLabel("Invoice workflow").selectOption("RetailProcurement");
  await page.getByRole("button", { name: "Check Amazon transaction" }).click();
  await expect(page.getByText("Success", { exact: true })).toBeVisible();
});
