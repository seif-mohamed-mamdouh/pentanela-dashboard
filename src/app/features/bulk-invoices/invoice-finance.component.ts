import {
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  signal,
} from "@angular/core";
import { FormsModule } from "@angular/forms";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { Observable, Subscription, map } from "rxjs";
import { WorkspaceAccount } from "../../core/models/api.models";
import { saveDownload } from "../../core/utils/api-error";
import {
  CustomerDocument,
  FinanceApi,
  Money,
  Params,
  financeError,
} from "./finance-api.service";
import { FinanceDetailComponent } from "./finance-detail.component";
import { TransactionLookupComponent } from "./transaction-lookup.component";

const reports = {
  invoices: {
    title: "Invoice history",
    columns: [
      "Invoice",
      "Status",
      "Issue date",
      "Due date",
      "Amount",
      "Purchase orders",
      "Shipments",
    ],
  },
  remittances: {
    title: "Remittances",
    columns: ["Payment", "Status", "Payment date", "Amount"],
  },
  deductions: {
    title: "Deductions",
    columns: [
      "Invoice",
      "Description",
      "Total",
      "Net paid",
      "Withheld",
      "Terms discounts",
    ],
  },
  missing: {
    title: "Missing invoice alerts",
    columns: ["Purchase order", "Shipment", "Shipped", "Reason"],
  },
  customers: {
    title: "Customer invoice PDFs (India)",
    columns: ["Purchase order", "Document"],
  },
  transactions: { title: "Transaction lookup", columns: [] },
};
type Kind = keyof typeof reports;
interface Row {
  cells: string[];
  id?: string;
  document?: CustomerDocument;
}
interface Page {
  rows: Row[];
  next?: Params;
  note?: string;
}
const amount = (m?: Money) =>
  m == null
    ? "—"
    : new Intl.NumberFormat("en-GB", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 6,
      }).format(m.currencyAmount) +
      " " +
      m.currencyCode;
const date = (s?: string) => (s ? s.slice(0, 10) : "—");
const token = (value?: string): Params | undefined =>
  value ? { nextToken: value } : undefined;

@Component({
  selector: "app-invoice-finance",
  imports: [FormsModule, FinanceDetailComponent, TransactionLookupComponent],
  styleUrl: "./invoices.css",
  templateUrl: "./invoice-finance.component.html",
})
export class InvoiceFinanceComponent {
  readonly account = input.required<WorkspaceAccount>();
  private readonly api = inject(FinanceApi);
  private readonly destroy = inject(DestroyRef);
  private request?: Subscription;
  private filters: Params = {};
  readonly kind = signal<Kind>("invoices");
  readonly options = computed(() =>
    (Object.keys(reports) as Kind[]).filter(
      (k) =>
        k !== "customers" ||
        !this.account().marketplaceId ||
        this.account().marketplaceId === "A21TJRUUN4KGV",
    ),
  );
  readonly reports = reports;
  readonly page = signal<Page | null>(null);
  readonly detail = signal("");
  readonly busy = signal(false);
  readonly error = signal("");
  readonly pageNumber = signal(1);
  from = "";
  to = "";
  modified = "";
  po = "";
  grace: number | null = 3;
  customerVersion = "2021-12-28";
  shipFrom = "";
  documentLimit: number | null = null;
  sortOrder = "";
  select(kind: Kind) {
    this.request?.unsubscribe();
    this.kind.set(kind);
    this.page.set(null);
    this.detail.set("");
    this.busy.set(false);
    this.error.set("");
    this.filters = {};
    this.from = this.to = this.modified = this.po = "";
    this.grace = 3;
    this.pageNumber.set(1);
    this.customerVersion = "2021-12-28";
    this.shipFrom = this.sortOrder = "";
    this.documentLimit = null;
  }
  search() {
    if (this.busy()) return;
    this.error.set("");
    this.detail.set("");
    this.page.set(null);
    this.pageNumber.set(1);
    const kind = this.kind();
    const params: Params = {};
    const from = this.from ? new Date(this.from) : null,
      to = this.to ? new Date(this.to) : null;
    if (from && to && from > to) {
      this.error.set("The end of the range must follow its start.");
      return;
    }
    if (kind === "invoices") {
      if (!!from !== !!to) {
        this.error.set("Provide both issue dates, or leave both blank.");
        return;
      }
      if (this.modified)
        params["invoicesModifiedAfter"] = new Date(this.modified).toISOString();
    }
    if (kind === "missing") params["graceDays"] = String(this.grace ?? 3);
    if (kind === "customers") params["version"] = this.customerVersion;
    if (kind === "customers" && this.po.trim()) params["po"] = this.po.trim();
    else {
      const keys =
        kind === "invoices"
          ? ["fromIssueDate", "toIssueDate"]
          : kind === "missing"
            ? ["shippedAfter", "shippedBefore"]
            : kind === "customers"
              ? ["createdAfter", "createdBefore"]
              : ["startDate", "endDate"];
      if (from) params[keys[0]] = from.toISOString();
      if (to) params[keys[1]] = to.toISOString();
      if (kind === "customers") {
        if (this.shipFrom.trim())
          params["shipFromPartyId"] = this.shipFrom.trim();
        if (this.sortOrder) params["sortOrder"] = this.sortOrder;
        if (this.documentLimit != null)
          params["limit"] = String(this.documentLimit);
        const end = to ?? new Date();
        params["createdBefore"] = end.toISOString();
        params["createdAfter"] = (
          from ?? new Date(+end - 86400_000)
        ).toISOString();
      }
    }
    this.filters = params;
    this.read(false);
  }
  read(next: boolean) {
    if (this.busy()) return;
    const cursor = next ? this.page()?.next : undefined;
    if (next && !cursor) return;
    this.busy.set(true);
    this.error.set("");
    this.detail.set("");
    this.request = this.query({ ...this.filters, ...cursor })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (page) => {
          this.page.set(page);
          if (next) this.pageNumber.update((n) => n + 1);
          this.busy.set(false);
        },
        error: (e) => {
          this.error.set(financeError(e));
          this.busy.set(false);
        },
      });
  }
  private query(params: Params): Observable<Page> {
    const id = this.account().id;
    switch (this.kind()) {
      case "invoices":
        return this.api.history(id, params).pipe(
          map((p) => ({
            rows: p.invoices.map((r) => ({
              id: r.invoiceIdentifier,
              cells: [
                r.invoiceNumber,
                r.status,
                date(r.issueDate),
                date(r.dueDate),
                amount(r.amount),
                r.purchaseOrderNumbers.join(", ") || "—",
                r.shipmentIdentifiers.join(", ") || "—",
              ],
            })),
            next: token(p.nextToken),
          })),
        );
      case "remittances":
        return this.api.remittances(id, params).pipe(
          map((r) => ({
            rows: (r.amazonResponse?.remittances ?? []).map((p) => ({
              id: p.uniquePaymentId,
              cells: [
                p.paymentNumber || p.uniquePaymentId,
                p.remittanceStatus || "—",
                date(p.paymentDate),
                amount(p.paymentAmount),
              ],
            })),
            next: token(r.amazonResponse?.nextToken),
          })),
        );
      case "deductions":
        return this.api.deductions(id, params).pipe(
          map((p) => ({
            rows: p.deductions.map((r) => ({
              cells: [
                r.invoiceNumber || "—",
                r.description || "—",
                amount(r.totalAmount),
                amount(r.netAmountPaid),
                amount(r.withholdingAmount),
                r.termsDiscounts.map(amount).join(", ") || "—",
              ],
            })),
            note: [
              p.paymentNumber || p.paymentId,
              p.paymentStatus,
              p.paymentDate && date(p.paymentDate),
            ]
              .filter(Boolean)
              .join(" · "),
            next: p.next
              ? {
                  startDate: p.startDate,
                  endDate: p.endDate,
                  ...Object.fromEntries(
                    Object.entries(p.next).filter(([, v]) => v != null),
                  ),
                }
              : undefined,
          })),
        );
      case "missing":
        return this.api.missing(id, params).pipe(
          map((p) => ({
            rows: p.alerts.map((r) => ({
              cells: [
                r.purchaseOrderNumber || "—",
                r.shipmentIdentifier,
                date(r.shippedAt),
                r.reason === "OnlyRejectedInvoices"
                  ? "Only rejected invoices"
                  : "No matching invoice",
              ],
            })),
            note:
              "Shipments from " +
              date(p.shippedAfter) +
              " to " +
              date(p.shippedBefore) +
              " · " +
              p.graceDays +
              "-day grace period",
            next: p.nextToken
              ? {
                  shippedAfter: p.shippedAfter,
                  shippedBefore: p.shippedBefore,
                  graceDays: String(p.graceDays),
                  nextToken: p.nextToken,
                }
              : undefined,
          })),
        );
      case "customers":
        if (params["po"])
          return this.api.customer(id, params["po"], params["version"]).pipe(
            map((r) => {
              const doc = r.amazonResponse?.payload ?? r.amazonResponse;
              return { rows: doc ? [this.customerRow(doc, params["po"])] : [] };
            }),
          );
        return this.api.customers(id, params).pipe(
          map((r) => {
            const page = r.amazonResponse?.payload ?? r.amazonResponse;
            return {
              rows: (page?.customerInvoices ?? page?.invoices ?? []).map((d) =>
                this.customerRow(d),
              ),
              next: token(page?.pagination?.nextToken),
            };
          }),
        );
      default:
        throw new Error("Select a finance report.");
    }
  }
  private customerRow(document: CustomerDocument, po = ""): Row {
    return {
      document,
      cells: [
        document.purchaseOrderNumber || po || "Invoice",
        document.content ? "Download PDF" : "Document unavailable",
      ],
    };
  }
  download(row: Row) {
    if (!row.document?.content) return;
    try {
      const bytes = Uint8Array.from(atob(row.document.content), (c) =>
        c.charCodeAt(0),
      );
      saveDownload(
        new Blob([bytes], { type: "application/pdf" }),
        "invoice-" + row.cells[0].replace(/[^a-z0-9-]/gi, "") + ".pdf",
      );
    } catch {
      this.error.set("The PDF returned by Amazon could not be decoded.");
    }
  }
}
