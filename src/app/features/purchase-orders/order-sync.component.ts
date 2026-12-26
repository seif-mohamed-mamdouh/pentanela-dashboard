import {
  Component,
  DestroyRef,
  inject,
  input,
  output,
  signal,
} from "@angular/core";
import { FormsModule } from "@angular/forms";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import {
  OrderSyncRequest,
  OrderSyncResult,
} from "../../core/models/api.models";
import { OperationsApiService } from "../../core/services/operations-api.service";
import { apiError } from "../../core/utils/api-error";

@Component({
  selector: "app-order-sync",
  imports: [FormsModule],
  template: ` <section class="panel workflow-panel">
    <div class="panel-heading">
      <h2>Sync Amazon purchase orders</h2>
      <button
        class="secondary-button"
        [disabled]="busy()"
        (click)="closed.emit()"
      >
        Close
      </button>
    </div>
    <form #form="ngForm" (ngSubmit)="start()">
      <fieldset [disabled]="busy()">
        <div class="form-grid">
          <label class="form-field"
            >Search Amazon by<select
              name="by"
              [(ngModel)]="changedOrders"
              (ngModelChange)="reset()"
            >
              <option [ngValue]="false">Order creation</option>
              <option [ngValue]="true">Last change</option>
            </select></label
          >
          <label class="form-field"
            >Time range<select
              name="range"
              [(ngModel)]="custom"
              (ngModelChange)="reset()"
            >
              <option [ngValue]="false">Last 24 hours</option>
              <option [ngValue]="true">Choose dates</option>
            </select></label
          >
          @if (custom) {
            <label class="form-field"
              >From (local time)<input
                type="datetime-local"
                name="start"
                [(ngModel)]="from"
                (ngModelChange)="reset()"
                required
            /></label>
            <label class="form-field"
              >To (local time)<input
                type="datetime-local"
                name="end"
                [(ngModel)]="to"
                (ngModelChange)="reset()"
                required
            /></label>
          }
        </div>
        @if (custom) {
          <p class="section-note">
            Choose up to seven days within the last six months.
          </p>
        }
        @if (error()) {
          <p class="inline-error" role="alert">{{ error() }}</p>
        }
        @if (result(); as page) {
          <p class="section-note" role="status">
            {{ total() }} orders imported for this time range.
            {{
              page.nextToken ? "More orders are available." : "Sync complete."
            }}
          </p>
        }
        <div class="action-row">
          @if (result()?.nextToken) {
            <button
              type="button"
              class="primary-button"
              [disabled]="busy()"
              (click)="more()"
            >
              Sync next page
            </button>
          } @else {
            <button class="primary-button" [disabled]="form.invalid || busy()">
              {{ busy() ? "Syncing…" : "Sync orders" }}
            </button>
          }
        </div>
      </fieldset>
    </form>
  </section>`,
})
export class OrderSyncComponent {
  readonly id = input.required<string>();
  readonly changed = output<void>();
  readonly closed = output<void>();
  private readonly api = inject(OperationsApiService);
  private readonly destroy = inject(DestroyRef);
  readonly busy = signal(false);
  readonly result = signal<OrderSyncResult | null>(null);
  readonly error = signal("");
  readonly total = signal(0);
  custom = false;
  changedOrders = false;
  from = "";
  to = "";
  reset() {
    this.result.set(null);
    this.total.set(0);
    this.error.set("");
  }
  start() {
    if (this.busy()) return;
    this.reset();
    const request: OrderSyncRequest = {
      vendorAccountId: this.id(),
      changed: this.changedOrders,
    };
    if (this.custom) {
      const from = new Date(this.from),
        to = new Date(this.to);
      if (
        !(from < to) ||
        to.getTime() > Date.now() ||
        +to - +from > 7 * 86400_000
      ) {
        this.error.set("Choose a past range of up to seven days.");
        return;
      }
      request.from = from.toISOString();
      request.to = to.toISOString();
    }
    this.run(request);
  }
  more() {
    const page = this.result();
    if (!this.busy() && page?.nextToken)
      this.run({
        vendorAccountId: this.id(),
        from: page.from,
        to: page.to,
        changed: page.changed,
        nextToken: page.nextToken,
      });
  }
  private run(request: OrderSyncRequest) {
    this.busy.set(true);
    this.error.set("");
    this.api
      .syncOrders(request)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (page) => {
          this.result.set(page);
          this.total.update((n) => n + page.imported);
          this.busy.set(false);
          this.changed.emit();
        },
        error: (e) => {
          this.error.set(
            apiError(e, "Orders could not be synced from Amazon."),
          );
          this.busy.set(false);
        },
      });
  }
}
