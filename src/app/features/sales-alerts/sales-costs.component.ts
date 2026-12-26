import {
  Component,
  DestroyRef,
  effect,
  inject,
  input,
  output,
  signal,
} from "@angular/core";
import { DatePipe, DecimalPipe } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { apiError } from "../../core/utils/api-error";
import { SalesAlertsApi, SalesCost } from "./sales-alerts-api.service";

@Component({
  selector: "app-sales-costs",
  imports: [FormsModule, DatePipe, DecimalPipe],
  template: ` <section class="panel workflow-panel">
    <div class="panel-heading">
      <h2>Unit costs</h2>
      <button class="secondary-button" (click)="edit()" [disabled]="saving()">
        Add unit cost
      </button>
    </div>
    @if (editing()) {
      <form #form="ngForm" class="inline-workform" (ngSubmit)="save()">
        <fieldset [disabled]="saving()">
          <legend>{{ fixedAsin ? "Edit unit cost" : "Add unit cost" }}</legend>
          <div class="form-grid">
            <label class="form-field"
              >ASIN<input
                name="asin"
                [(ngModel)]="asin"
                [readOnly]="!!fixedAsin"
                maxlength="10"
                pattern="[A-Za-z0-9]{10}"
                required
            /></label>
            <label class="form-field"
              >Unit cost<input
                name="cost"
                type="number"
                step="0.000001"
                min="0.000001"
                max="999999999999.999999"
                [(ngModel)]="cost"
                required
            /></label>
            <label class="form-field"
              >Currency<input
                name="currency"
                [(ngModel)]="currency"
                placeholder="EGP"
                maxlength="3"
                pattern="[A-Za-z]{3}"
                required
            /></label>
            <label class="check-field"
              ><input
                type="checkbox"
                name="enabled"
                [(ngModel)]="enabled"
              />Monitor this ASIN</label
            >
          </div>
          <p class="section-note">
            Changes apply from the current UTC hour. Use the currency of the
            Amazon sales report.
          </p>
          @if (saveError()) {
            <p class="inline-error" role="alert">{{ saveError() }}</p>
          }
          <div class="action-row">
            <button
              class="primary-button"
              [disabled]="form.invalid || saving()"
            >
              {{ saving() ? "Saving…" : "Save unit cost" }}
            </button>
            <button
              type="button"
              class="text-button"
              (click)="editing.set(false)"
            >
              Cancel
            </button>
          </div>
        </fieldset>
      </form>
    }
    @if (feedback()) {
      <p class="section-note" role="status">{{ feedback() }}</p>
    }
    @if (loading()) {
      <p class="section-note" role="status">Loading unit costs…</p>
    } @else if (error()) {
      <p class="inline-error" role="alert">
        {{ error() }}
        <button class="text-button" (click)="reload()">Retry costs</button>
      </p>
    } @else if (rows().length) {
      <div
        class="table-scroller"
        tabindex="0"
        role="region"
        aria-label="Configured unit costs"
      >
        <table>
          <thead>
            <tr>
              <th>ASIN</th>
              <th>Unit cost</th>
              <th>Monitoring</th>
              <th>Effective from (UTC)</th>
              <th><span class="sr-only">Action</span></th>
            </tr>
          </thead>
          <tbody>
            @for (row of rows(); track row.asin) {
              <tr>
                <td>
                  <b>{{ row.asin }}</b>
                </td>
                <td>{{ row.unitCost | number: "1.2-6" }} {{ row.currency }}</td>
                <td>{{ row.enabled ? "Enabled" : "Paused" }}</td>
                <td>
                  {{
                    row.effectiveFromHourUtc | date: "dd MMM y, HH:mm" : "UTC"
                  }}
                </td>
                <td>
                  <button
                    class="text-button"
                    [attr.aria-label]="'Edit ' + row.asin"
                    [disabled]="saving()"
                    (click)="edit(row)"
                  >
                    Edit
                  </button>
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    } @else {
      <p class="section-note">
        {{
          offset()
            ? "No more unit costs."
            : "Add the first unit cost to start monitoring this account."
        }}
      </p>
    }
    @if (offset() || more()) {
      <div class="table-footer">
        <span>Page {{ offset() / size + 1 }}</span>
        <div class="action-row">
          <button
            class="pagination-button"
            [disabled]="loading() || !offset()"
            (click)="offset.set(offset() - size)"
          >
            Previous
          </button>
          <button
            class="pagination-button"
            [disabled]="loading() || !more()"
            (click)="offset.set(offset() + size)"
          >
            Next
          </button>
        </div>
      </div>
    }
  </section>`,
})
export class SalesCostsComponent {
  readonly id = input.required<string>();
  readonly changed = output<void>();
  private readonly api = inject(SalesAlertsApi);
  private readonly destroy = inject(DestroyRef);
  readonly size = 25;
  readonly offset = signal(0);
  readonly revision = signal(0);
  readonly rows = signal<SalesCost[]>([]);
  readonly more = signal(false);
  readonly editing = signal(false);
  readonly saving = signal(false);
  readonly loading = signal(false);
  readonly error = signal("");
  readonly saveError = signal("");
  readonly feedback = signal("");
  asin = "";
  fixedAsin = "";
  cost: number | null = null;
  currency = "";
  enabled = true;
  constructor() {
    effect((cleanup) => {
      this.revision();
      this.loading.set(true);
      this.error.set("");
      this.more.set(false);
      const sub = this.api
        .costs(this.id(), this.offset(), this.size + 1)
        .subscribe({
          next: (rows) => {
            this.rows.set(rows.slice(0, this.size));
            this.more.set(rows.length > this.size);
            this.loading.set(false);
          },
          error: (e) => {
            this.error.set(apiError(e));
            this.loading.set(false);
          },
        });
      cleanup(() => sub.unsubscribe());
    });
  }
  reload() {
    this.revision.update((n) => n + 1);
  }
  edit(row?: SalesCost) {
    this.fixedAsin = this.asin = row?.asin ?? "";
    this.currency = row?.currency ?? "";
    this.cost = row?.unitCost ?? null;
    this.enabled = row?.enabled ?? true;
    this.saveError.set("");
    this.feedback.set("");
    this.editing.set(true);
  }
  save() {
    if (this.saving() || this.cost == null || this.cost <= 0) return;
    this.saving.set(true);
    this.saveError.set("");
    this.api
      .setCost(this.id(), this.asin.trim().toUpperCase(), {
        unitCost: this.cost,
        currency: this.currency.trim().toUpperCase(),
        enabled: this.enabled,
      })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (row) => {
          this.saving.set(false);
          this.editing.set(false);
          this.feedback.set("Unit cost saved for " + row.asin + ".");
          this.offset.set(0);
          this.reload();
          this.changed.emit();
        },
        error: (e) => {
          this.saving.set(false);
          this.saveError.set(apiError(e));
        },
      });
  }
}
