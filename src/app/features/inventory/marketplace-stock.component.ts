import { Component, DestroyRef, inject, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { VendorAccountsService } from "../../core/services/vendor-accounts.service";
import { VendorContextService } from "../../core/state/vendor-context.service";
import { WorkspaceAccount } from "../../core/models/api.models";
import { apiError } from "../../core/utils/api-error";
import {
  InventoryApi,
  MarketReport,
  MarketRow,
  reportDay,
  reportLabel,
  stockInput,
} from "./inventory-api.service";

@Component({
  selector: "app-marketplace-stock",
  imports: [FormsModule],
  templateUrl: "./marketplace-stock.component.html",
})
export class MarketplaceStockComponent {
  readonly vendors = inject(VendorAccountsService);
  private readonly api = inject(InventoryApi);
  private readonly destroy = inject(DestroyRef);
  private timer?: ReturnType<typeof setTimeout>;
  readonly selection = signal<string[]>([]);
  readonly reports = signal<MarketReport[]>([]);
  readonly reportDate = signal("");
  readonly result = signal<MarketRow[] | null>(null);
  readonly columns = signal<string[]>([]);
  readonly busy = signal(false);
  readonly waiting = signal(false);
  readonly error = signal("");
  readonly minDate = reportDay(1460);
  readonly maxDate = reportDay(4);
  readonly label = reportLabel;
  date = "";
  source = "";
  constructor() {
    const account = inject(VendorContextService).selected();
    if (account?.isActive && account.catalogAccess !== false)
      this.selection.set([account.id]);
    this.destroy.onDestroy(() => clearTimeout(this.timer));
  }
  unavailable(account: WorkspaceAccount) {
    if (this.selection().includes(account.id)) return false;
    return (
      this.selection().length >= 5 ||
      (!!account.marketplaceId &&
        this.vendors
          .catalogAccounts()
          .some(
            (v) =>
              this.selection().includes(v.id) &&
              v.marketplaceId === account.marketplaceId,
          ))
    );
  }
  toggle(id: string, checked: boolean) {
    this.selection.update((ids) =>
      checked ? [...ids, id] : ids.filter((v) => v !== id),
    );
  }
  reset() {
    clearTimeout(this.timer);
    this.reports.set([]);
    this.reportDate.set("");
    this.result.set(null);
    this.error.set("");
    this.waiting.set(false);
  }
  request() {
    if (
      this.busy() ||
      this.selection().length < 2 ||
      this.selection().length > 5
    )
      return;
    this.reset();
    this.busy.set(true);
    this.api
      .requestMarkets(this.selection(), this.date)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (data) => {
          this.reports.set(data.marketplaces);
          this.reportDate.set(data.reportDate);
          this.busy.set(false);
        },
        error: (e) => this.failed(e),
      });
  }
  retryReport(accountId: string) {
    if (this.busy() || this.waiting()) return;
    this.busy.set(true);
    this.error.set("");
    this.result.set(null);
    this.api
      .request(accountId, this.reportDate())
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (report) => {
          this.reports.update((list) =>
            list.map((row) =>
              row.accountId === accountId
                ? {
                    accountId,
                    reportId: report.reportId,
                    processingStatus: report.processingStatus,
                  }
                : row,
            ),
          );
          this.busy.set(false);
        },
        error: (e) => this.failed(e),
      });
  }
  references() {
    return this.reports().flatMap((row) =>
      row.reportId
        ? [{ accountId: row.accountId, reportId: row.reportId }]
        : [],
    );
  }
  compare() {
    if (this.busy() || this.waiting()) return;
    try {
      const asins = stockInput(this.source, false);
      this.result.set(null);
      this.comparePage(this.references(), asins);
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }
  private comparePage(
    refs: { accountId: string; reportId: string }[],
    asins: string[],
  ) {
    this.busy.set(true);
    this.error.set("");
    this.api
      .compareMarkets(this.reportDate(), refs, asins)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (data) => {
          this.busy.set(false);
          this.reports.update((old) =>
            old.map(
              (row) =>
                data.marketplaces.find((v) => v.accountId === row.accountId) ??
                row,
            ),
          );
          if (data.pollAfterSeconds != null) {
            this.waiting.set(true);
            this.timer = setTimeout(
              () => this.comparePage(refs, asins),
              Math.max(1, data.pollAfterSeconds) * 1000,
            );
          } else {
            this.waiting.set(false);
            this.columns.set(data.marketplaces.map((row) => row.accountId));
            this.result.set(data.items ?? []);
          }
        },
        error: (e) => this.failed(e),
      });
  }
  cell(row: MarketRow, id: string): string | number {
    const value = row.marketplaces.find((v) => v.accountId === id);
    return (
      value?.amazonSellableUnits ??
      (value?.status === "MissingAmazonData"
        ? "Missing Amazon data"
        : "Report unavailable")
    );
  }
  private failed(e: unknown) {
    this.waiting.set(false);
    this.busy.set(false);
    this.error.set(
      apiError(e, "Amazon inventory could not be retrieved. Try again."),
    );
  }
}
