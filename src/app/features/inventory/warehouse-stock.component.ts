import { Component, DestroyRef, inject, input, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { HttpErrorResponse } from "@angular/common/http";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { apiError } from "../../core/utils/api-error";
import {
  InventoryApi,
  InventoryReport,
  StockInput,
  WarehouseRow,
  reportDay,
  reportLabel,
  stockInput,
} from "./inventory-api.service";

@Component({
  selector: "app-warehouse-stock",
  imports: [FormsModule],
  template: ` <section class="panel workflow-panel">
      <div class="panel-heading">
        <h2>Daily inventory report</h2>
        @if (report()) {
          <button class="text-button" (click)="reset()" [disabled]="busy()">
            New report
          </button>
        }
      </div>
      @if (report(); as r) {
        <dl class="operating-facts">
          <div>
            <dt>Report date</dt>
            <dd>{{ r.reportDate || "Awaiting date" }}</dd>
          </div>
          <div>
            <dt>Amazon status</dt>
            <dd>
              <span
                class="status-tag"
                [class.tag-green]="r.processingStatus === 'DONE'"
                >{{ label(r.processingStatus) }}</span
              >
            </dd>
          </div>
        </dl>
        @if (pending()) {
          <p class="section-note" role="status">
            The report status updates automatically while Amazon prepares it.
          </p>
        }
        @if (
          r.processingStatus === "CANCELLED" || r.processingStatus === "FATAL"
        ) {
          <p class="section-note">
            Amazon could not provide this report. Request a new report or choose
            another day.
          </p>
        }
      } @else {
        <form #form="ngForm" (ngSubmit)="request()" class="query-controls">
          <label class="form-field"
            >Report date (optional)<input
              type="date"
              name="date"
              [(ngModel)]="date"
              [min]="minDate"
              [max]="maxDate"
          /></label>
          <button class="primary-button" [disabled]="busy() || form.invalid">
            {{ busy() ? "Requesting…" : "Request report" }}
          </button>
        </form>
        <p class="section-note">
          Leave the date blank for the latest published day. Daily inventory has
          a 72-hour publication delay.
        </p>
      }
      @if (error()) {
        <p class="inline-error" role="alert">{{ error() }}</p>
        @if (report() && pending()) {
          <button
            class="secondary-button"
            [disabled]="busy()"
            (click)="check()"
          >
            Check report status
          </button>
        }
      }
    </section>
    @if (report(); as r) {
      <section class="panel workflow-panel">
        <h2>Warehouse counts</h2>
        <label class="form-field mt-4"
          >ASIN and warehouse units<textarea
            rows="5"
            [(ngModel)]="source"
            [disabled]="busy()"
            placeholder="B012345678, 42"
            aria-describedby="counts-help"
          ></textarea>
        </label>
        <p class="section-note" id="counts-help">
          Paste one ASIN and its count per line, separated by a comma or tab.
          Use counts from {{ r.reportDate || "the report date" }}.
        </p>
        <button
          class="primary-button"
          [disabled]="busy() || r.processingStatus !== 'DONE' || !source.trim()"
          (click)="compare()"
        >
          Compare counts
        </button>
        @if (inputError()) {
          <p class="inline-error" role="alert">{{ inputError() }}</p>
        }
      </section>
    }
    @if (rows(); as items) {
      <section class="panel workflow-panel">
        <div class="panel-heading">
          <h2>Warehouse comparison</h2>
          <span class="muted">{{ items.length }} ASINs</span>
        </div>
        <p class="section-note">
          Difference is warehouse units minus Amazon sellable units.
          @if (updated()) {
            Amazon last updated {{ updated() }}.
          }
        </p>
        <div
          class="table-scroller"
          tabindex="0"
          role="region"
          aria-label="Warehouse comparison"
        >
          <table>
            <thead>
              <tr>
                <th>ASIN</th>
                <th>Warehouse units</th>
                <th>Amazon sellable units</th>
                <th>Difference</th>
                <th>Result</th>
              </tr>
            </thead>
            <tbody>
              @for (row of items; track row.asin) {
                <tr>
                  <td>
                    <b>{{ row.asin }}</b>
                  </td>
                  <td>{{ row.warehouseUnits }}</td>
                  <td>{{ row.amazonSellableUnits ?? "Unavailable" }}</td>
                  <td>{{ row.warehouseMinusAmazonUnits ?? "—" }}</td>
                  <td>
                    {{
                      row.status === "MissingAmazonData"
                        ? "Missing Amazon data"
                        : row.status
                    }}
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </section>
    }`,
})
export class WarehouseStockComponent {
  readonly id = input.required<string>();
  private readonly api = inject(InventoryApi);
  private readonly destroy = inject(DestroyRef);
  private timer?: ReturnType<typeof setTimeout>;
  private waitingItems?: StockInput[];
  readonly minDate = reportDay(1460);
  readonly maxDate = reportDay(4);
  readonly report = signal<InventoryReport | null>(null);
  readonly rows = signal<WarehouseRow[] | null>(null);
  readonly busy = signal(false);
  readonly error = signal("");
  readonly inputError = signal("");
  readonly updated = signal("");
  readonly label = reportLabel;
  date = "";
  source = "";
  constructor() {
    this.destroy.onDestroy(() => clearTimeout(this.timer));
  }
  pending() {
    return ["IN_QUEUE", "IN_PROGRESS"].includes(
      this.report()?.processingStatus ?? "",
    );
  }
  reset() {
    clearTimeout(this.timer);
    this.waitingItems = undefined;
    this.report.set(null);
    this.rows.set(null);
    this.error.set("");
    this.inputError.set("");
    this.updated.set("");
  }
  request() {
    if (this.busy()) return;
    this.reset();
    this.busy.set(true);
    this.api
      .request(this.id(), this.date)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (report) => this.receive(report),
        error: (e) => this.failed(e),
      });
  }
  check() {
    const report = this.report();
    if (!report || this.busy()) return;
    clearTimeout(this.timer);
    this.busy.set(true);
    this.error.set("");
    this.api
      .status(this.id(), report.reportId)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (status) => this.receive(status),
        error: (e) => this.failed(e),
      });
  }
  compare() {
    try {
      this.compareItems(stockInput(this.source, true));
    } catch (e) {
      this.inputError.set((e as Error).message);
    }
  }
  private compareItems(items: StockInput[]) {
    const report = this.report();
    if (!report || this.busy()) return;
    this.busy.set(true);
    this.inputError.set("");
    this.rows.set(null);
    this.error.set("");
    this.api
      .compare(this.id(), report.reportId, items)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (result) => {
          this.waitingItems = result.items ? undefined : items;
          this.rows.set(result.items ?? null);
          this.updated.set(result.amazonLastUpdatedDate ?? "");
          this.receive(result.report);
        },
        error: (e) => {
          if (
            e instanceof HttpErrorResponse &&
            e.status === 409 &&
            e.error?.report
          )
            this.receive(e.error.report);
          else this.failed(e);
        },
      });
  }
  private receive(report: InventoryReport) {
    this.report.set(report);
    this.busy.set(false);
    if (this.pending())
      this.timer = setTimeout(
        () => this.check(),
        Math.max(report.pollAfterSeconds ?? 15, 1) * 1000,
      );
    else if (report.processingStatus === "DONE" && this.waitingItems) {
      const items = this.waitingItems;
      this.waitingItems = undefined;
      this.compareItems(items);
    }
  }
  private failed(e: unknown) {
    this.busy.set(false);
    this.error.set(
      apiError(e, "Amazon inventory could not be retrieved. Try again."),
    );
  }
}
