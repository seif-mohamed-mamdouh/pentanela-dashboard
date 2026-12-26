import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { mockApi, user } from "./fixtures";

const api = "/api/vendor/invoices/bulk";
const submissionId = "e98b45fb-fba9-473f-a129-d5cc59240a31";
const summary = {
  submissionId,
  vendorAccountId: "vendor-0",
  vendorCode: "PNEGY",
  marketplaceId: "test-market",
  isSandbox: true,
  createdAtUtc: "2026-11-10T09:00:00Z",
  invoiceCount: 1,
  requestsByStatus: { Queued: 1 },
};
const valid = {
  invoiceNumber: "0017",
  invoiceTotal: { amount: "12.50", currencyCode: "EGP" },
  items: [{ purchaseOrderNumber: "PO001" }],
};
const validRow = {
  inputNumber: 2,
  invoiceNumber: "0017",
  errors: [],
  isValid: true,
};
const invalidRow = {
  inputNumber: 1,
  invoiceNumber: "0016",
  errors: [{ path: "invoiceDate", message: "Provide an invoice date." }],
  isValid: false,
};
const preview = {
  vendorAccountId: "vendor-0",
  invoices: [valid],
  results: [invalidRow, validRow],
};
function status(state: string, nextCheckAtUtc: string | null = null) {
  return {
    submission: { ...summary, requestsByStatus: { [state]: 1 } },
    requests: [
      {
        requestId: "dispatch-1",
        splitFromRequestId: null,
        status: state,
        invoiceNumbers: ["0017"],
        amazonTransactionId: "TX-17",
        amazonTransactionStatus: null,
        submittedAtUtc: null,
        nextCheckAtUtc,
        submitAttempts: [],
        latestStatusCheck: null,
      },
    ],
  };
}

test("file import reviews mixed results, queues only approved payloads, and reopens a live submission", async ({
  page,
}) => {
  await mockApi(page);
  let queued = 0;
  let statusReads = 0;
  await page.route("**/api/vendor/invoices/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname.endsWith("/history")) {
      expect(url.searchParams.get("vendorAccountId")).toBe("vendor-0");
      return route.fulfill({ json: queued ? [summary] : [] });
    }
    if (url.pathname.endsWith("/import")) {
      expect(req.headers()["content-type"]).toContain(
        "multipart/form-data; boundary=",
      );
      const body = req.postDataBuffer()!.toString();
      expect(body).toContain('name="vendorAccountId"\r\n\r\nvendor-0');
      expect(body).toContain('name="file"; filename="invoices.csv"');
      return route.fulfill({ json: preview });
    }
    if (url.pathname.endsWith("/submit")) {
      expect(req.postDataJSON()).toEqual({
        vendorAccountId: "vendor-0",
        invoices: [valid],
      });
      queued++;
      return route.fulfill({
        status: 202,
        json: {
          submissionId,
          queuedCount: 1,
          results: [{ ...validRow, inputNumber: 1 }],
        },
      });
    }
    if (url.pathname.endsWith("/status")) {
      statusReads++;
      return route.fulfill({ json: status("ValidationSucceeded") });
    }
    if (url.pathname.endsWith("/" + submissionId)) {
      return route.fulfill({
        json: {
          status: status("Accepted"),
          invoices: [valid],
          results: [{ ...validRow, inputNumber: 1 }],
        },
      });
    }
    return route.fallback();
  });
  await page.goto("/dashboard");
  await page.getByRole("link", { name: "Bulk invoices", exact: true }).click();
  await page
    .getByLabel("Vendor account", { exact: true })
    .selectOption("vendor-0");
  await page
    .getByLabel("Invoice file")
    .setInputFiles({
      name: "invoices.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("invoiceNumber\n0016\n0017"),
    });
  await page.getByRole("button", { name: "Preview invoices" }).click();
  await expect(page.getByText("Provide an invoice date.")).toBeVisible();
  await page.getByText("Invoices ready to queue (1)").click();
  await expect(page.getByRole("cell", { name: "12.50 EGP" })).toBeVisible();
  expect(queued).toBe(0);
  await page.getByRole("button", { name: "Queue 1 invoice" }).click();
  await expect(
    page.getByRole("region", { name: "Submission result" }),
  ).toContainText("1 queued");
  await expect(page.getByText("1 skipped", { exact: false })).toBeVisible();
  await page.getByRole("link", { name: "View submission" }).click();
  await expect(page).toHaveURL("/bulk-invoices/" + submissionId);
  await page.reload();
  await expect(
    page.getByText("Accepted by Amazon", { exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Working account")).toHaveValue("vendor-0");
  await expect(
    page.getByText("Validation succeeded", { exact: true }),
  ).toBeVisible({ timeout: 12_000 });
  expect(statusReads).toBeGreaterThan(0);
  await page.getByText("Submitted invoice data (1)").click();
  await expect(page.locator("pre")).toContainText("PO001");
  await page.getByRole("link", { name: "‹ Bulk invoices" }).click();
  await expect(
    page.getByRole("region", { name: "Submission history" }).getByRole("link"),
  ).toHaveAttribute("href", "/bulk-invoices/" + submissionId);
  expect(queued).toBe(1);
});

test("JSON revalidation shows original input positions on 422 and clears the draft on account change", async ({
  page,
}) => {
  await mockApi(page, "User");
  await page.route("**/api/vendor/invoices/history?**", (route) =>
    new URL(route.request().url()).searchParams.get("vendorAccountId") ===
    "vendor-0"
      ? route.fulfill({ json: [] })
      : route.fulfill({
          status: 404,
          json: { detail: "The Vendor account is unavailable." },
        }),
  );
  await page.route("**" + api + "/preview", (route) => {
    expect(route.request().postDataJSON()).toEqual({
      vendorAccountId: "vendor-0",
      invoices: [{}, valid],
    });
    return route.fulfill({ json: preview });
  });
  await page.route(
    "**/api/vendor/invoices/direct-fulfillment/submit",
    (route) =>
      route.fulfill({
        status: 422,
        json: {
          submissionId: null,
          queuedCount: 0,
          results: [
            {
              ...invalidRow,
              invoiceNumber: "0017",
              errors: [{ path: "invoiceNumber", message: "Already reserved." }],
            },
          ],
        },
      }),
  );
  await page.goto("/bulk-invoices");
  await page.getByLabel("Working account").selectOption("vendor-0");
  await page.getByRole("button", { name: "Paste JSON" }).click();
  const input = page.getByRole("textbox", { name: "Invoice JSON" });
  await input.fill("{");
  await page.getByRole("button", { name: "Preview invoices" }).click();
  await expect(page.getByRole("alert")).toContainText("JSON could not be read");
  const source = JSON.stringify({ invoices: [{}, valid] });
  await input.fill(source);
  await page.getByRole("button", { name: "Preview invoices" }).click();
  await page.getByRole("button", { name: "Queue 1 invoice" }).click();
  await expect(page.getByText("0 queued")).toBeVisible();
  await expect(
    page.locator(".issue-row").filter({ hasText: "Input 2" }),
  ).toContainText("Already reserved.");
  await page.getByRole("button", { name: "Return to source" }).click();
  await expect(input).toHaveValue(source);
  await page.getByLabel("Working account").selectOption("vendor-1");
  await expect(page.getByRole("alert")).toContainText(
    "Invoice access is unavailable",
  );
  await expect(
    page.getByRole("button", { name: "Preview invoices" }),
  ).toHaveCount(0);
  await expect(page.getByText("Manage invoice access")).toHaveCount(0);
  await page.getByLabel("Working account").selectOption("vendor-0");
  await page.getByRole("button", { name: "Paste JSON" }).click();
  await expect(input).toHaveValue("");
});

test("a saved status page limits retries to eligible requests and refreshes a conflict", async ({
  page,
}) => {
  await mockApi(page);
  let state = status("RetryAvailable", "2020-01-01T00:00:00Z");
  await page.route("**" + api + "/" + submissionId, (route) =>
    route.fulfill({ json: { status: state, results: [], invoices: [] } }),
  );
  await page.route("**" + api + "/" + submissionId + "/retry", (route) => {
    expect(route.request().method()).toBe("POST");
    state = status("Uncertain");
    return route.fulfill({
      status: 409,
      json: { detail: "No requests are eligible for retry at this time." },
    });
  });
  await page.route("**" + api + "/" + submissionId + "/status", (route) =>
    route.fulfill({ json: state }),
  );
  await page.goto("/bulk-invoices/" + submissionId);
  await page.getByRole("button", { name: "Retry eligible requests" }).click();
  await expect(page.getByText("Acceptance uncertain")).toBeVisible();
  await expect(
    page.getByText("No requests are eligible for retry at this time."),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Retry eligible requests" }),
  ).toHaveCount(0);
  state = status("RetryAvailable", "2099-01-01T00:00:00Z");
  await page.getByRole("button", { name: "Refresh status" }).click();
  await expect(
    page.getByText("Retry available from", { exact: false }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Retry eligible requests" }),
  ).toHaveCount(0);
  await page.getByLabel("Working account").selectOption("vendor-1");
  await expect(page).toHaveURL("/bulk-invoices");
  await expect(page.getByLabel("Vendor account", { exact: true })).toHaveValue(
    "vendor-1",
  );
});

test("admin grants and revokes invoice access on the selected account; workspace fits mobile", async ({
  page,
}) => {
  await mockApi(page);
  const actions: string[] = [];
  await page.route("**/api/auth/users", (route) =>
    route.fulfill({
      json: [
        user,
        { ...user, id: "staff-1", username: "Invoice staff", role: "User" },
      ],
    }),
  );
  await page.route("**/api/vendor/invoices/history?**", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route(
    "**/api/vendor-accounts/vendor-0/invoice-access/staff-1",
    (route) => {
      actions.push(route.request().method());
      return route.fulfill({ status: 204 });
    },
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/bulk-invoices");
  await page
    .getByLabel("Vendor account", { exact: true })
    .selectOption("vendor-0");
  await page.getByText("Manage invoice access").click();
  await page.getByLabel("Team member", { exact: true }).selectOption("staff-1");
  await page.getByRole("button", { name: "Grant access" }).click();
  await expect(
    page.getByText("Access granted to Invoice staff."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Revoke access" }).click();
  expect(actions).toEqual(["PUT"]);
  await page.getByRole("button", { name: "Confirm revoke" }).click();
  await expect(
    page.getByText("Access revoked for Invoice staff."),
  ).toBeVisible();
  expect(actions).toEqual(["PUT", "DELETE"]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(
    (await new AxeBuilder({ page }).include("main").analyze()).violations,
  ).toEqual([]);
});
