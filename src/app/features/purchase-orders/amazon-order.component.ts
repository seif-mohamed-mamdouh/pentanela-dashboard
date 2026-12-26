import { DatePipe, JsonPipe } from "@angular/common";
import {
  Component,
  DestroyRef,
  OnInit,
  inject,
  input,
  signal,
} from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { FormsModule } from "@angular/forms";
import { map, Observable } from "rxjs";
import {
  AmazonOrder,
  AmazonOrderStatusPage,
} from "../../core/models/api.models";
import { OperationsApiService } from "../../core/services/operations-api.service";
import { apiError } from "../../core/utils/api-error";

interface AmazonOrderResult {
  order?: AmazonOrder;
  status?: AmazonOrderStatusPage;
}

@Component({
  selector: "app-amazon-order",
  imports: [FormsModule, DatePipe, JsonPipe],
  template: `
    <div class="query-controls">
      <label class="form-field"
        >Amazon purchase order number
        <input
          maxlength="8"
          placeholder="8 letters or digits"
          [(ngModel)]="number"
          (ngModelChange)="clear()"
          [disabled]="busy()"
        />
      </label>
      <button
        type="button"
        class="secondary-button"
        [disabled]="busy() || !valid()"
        (click)="read(false)"
      >
        Get live order
      </button>
      <button
        type="button"
        class="secondary-button"
        [disabled]="busy() || !valid()"
        (click)="read(true)"
      >
        Get live status
      </button>
    </div>
    @if (number && !valid()) {
      <p class="text-xs muted">
        Use the eight letters or digits from the Amazon order number.
      </p>
    }
    @if (busy()) {
      <p role="status" class="text-xs">Checking Amazon…</p>
    }
    @if (error()) {
      <p role="alert" class="inline-error">{{ error() }}</p>
    }
    @if (result(); as response) {
      <h3 role="status">
        Live Amazon {{ response.order ? "order" : "status" }} · {{ number }}
      </h3>
      @if (response.order; as order) {
        <dl class="operating-facts">
          <div>
            <dt>Amazon state</dt>
            <dd>{{ order.purchaseOrderState || "Unspecified" }}</dd>
          </div>
          <div>
            <dt>Order date</dt>
            <dd>
              {{
                (order.orderDetails?.purchaseOrderDate | date: "medium") ||
                  "Unspecified"
              }}
            </dd>
          </div>
        </dl>
        @for (item of order.orderDetails?.items; track $index) {
          <p class="report-line text-xs">
            <b>{{
              item.vendorProductIdentifier ||
                item.amazonProductIdentifier ||
                item.itemSequenceNumber
            }}</b>
            <span
              >Ordered {{ item.orderedQuantity?.amount }}
              {{ item.orderedQuantity?.unitOfMeasure }}</span
            >
          </p>
        }
      }
      @for (record of response.status?.ordersStatus; track $index) {
        <p class="mt-2">{{ record.purchaseOrderStatus }}</p>
        @for (item of record.itemStatus; track $index) {
          <p class="report-line text-xs">
            <b>Line {{ item.itemSequenceNumber }}</b>
            <span>{{
              item.acknowledgementStatus?.confirmationStatus ||
                "No confirmation"
            }}</span>
            <span
              >Accepted quantity
              {{
                item.acknowledgementStatus?.acceptedQuantity?.amount ?? "—"
              }}</span
            >
          </p>
        }
      }
      @if (response.status && !response.status.ordersStatus?.length) {
        <p class="mt-2">Amazon returned no status for this order.</p>
      }
      <details class="report-details">
        <summary>Full Amazon response</summary>
        <pre tabindex="0">{{ response.order || response.status | json }}</pre>
      </details>
      <p class="text-xs muted">
        This lookup leaves saved orders and acknowledgments unchanged.
      </p>
    }
  `,
})
export class AmazonOrderComponent implements OnInit {
  readonly accountId = input.required<string>();
  readonly initialNumber = input("");
  readonly busy = signal(false);
  readonly error = signal("");
  readonly result = signal<AmazonOrderResult | null>(null);
  private readonly api = inject(OperationsApiService);
  private readonly destroy = inject(DestroyRef);
  number = "";

  ngOnInit() {
    this.number = this.initialNumber();
  }
  valid() {
    return /^[A-Za-z0-9]{8}$/.test(this.number);
  }
  clear() {
    this.error.set("");
    this.result.set(null);
  }

  read(status: boolean) {
    if (this.busy() || !this.valid()) return;
    this.clear();
    this.busy.set(true);
    const request: Observable<AmazonOrderResult> = status
      ? this.api
          .amazonOrderStatus(this.accountId(), this.number)
          .pipe(map((status) => ({ status })))
      : this.api
          .amazonOrder(this.accountId(), this.number)
          .pipe(map((order) => ({ order })));
    request.pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (data) => {
        this.result.set(data);
        this.busy.set(false);
      },
      error: (e) => {
        this.error.set(
          apiError(e, "The live Amazon order could not be read. Try again."),
        );
        this.busy.set(false);
      },
    });
  }
}
