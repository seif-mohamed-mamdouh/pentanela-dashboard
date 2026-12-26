import {
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  input,
  output,
  signal,
} from "@angular/core";
import { DatePipe } from "@angular/common";
import { HttpErrorResponse } from "@angular/common/http";
import { FormsModule } from "@angular/forms";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { OperationsApiService } from "../../core/services/operations-api.service";
import { VendorAccountsService } from "../../core/services/vendor-accounts.service";
import {
  AcknowledgeItemRequest,
  OrderAcknowledgement,
  PurchaseOrderDto,
  PurchaseOrderItemDto,
} from "../../core/models/api.models";
import { apiError } from "../../core/utils/api-error";
import { AuthService } from "../../core/auth/auth.service";
import { AmazonOrderComponent } from "./amazon-order.component";

@Component({
  selector: "app-order-detail",
  imports: [FormsModule, DatePipe, AmazonOrderComponent],
  templateUrl: "./order-detail.component.html",
})
export class OrderDetailComponent implements OnInit {
  readonly id = input.required<string>();
  readonly closed = output<void>();
  readonly changed = output<void>();
  private readonly api = inject(OperationsApiService);
  private readonly destroy = inject(DestroyRef);
  readonly vendors = inject(VendorAccountsService);
  readonly isAdmin = inject(AuthService).isAdmin;
  readonly order = signal<PurchaseOrderDto | null>(null);
  readonly ack = signal<OrderAcknowledgement | null>(null);
  readonly loading = signal(false);
  readonly checking = signal(false);
  readonly submitting = signal(false);
  readonly statusKnown = signal(false);
  readonly error = signal("");
  readonly inactiveLines = computed(() =>
    (this.order()?.items ?? []).filter((line) => line.orderedQuantity === 0),
  );
  lines: PurchaseOrderItemDto[] = [];
  items: AcknowledgeItemRequest[] = [];
  readonly canSend = computed(() => {
    const order = this.order(),
      ack = this.ack();
    if (
      !order?.amazonUpdatedAtUtc ||
      !this.statusKnown() ||
      !["New", "Acknowledged"].includes(order.orderStatus)
    )
      return false;
    if (ack?.state === "Confirmed")
      return Date.parse(order.amazonUpdatedAtUtc) > Date.parse(ack.submittedAt);
    return order.orderStatus === "New" && (!ack || ack.state === "Rejected");
  });
  ngOnInit() {
    this.load();
  }
  private load(checkStatus = true) {
    this.loading.set(true);
    this.api
      .order(this.id())
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (order) => {
          this.order.set(order);
          this.lines = (order.items ?? []).filter(
            (line) => line.orderedQuantity > 0,
          );
          this.items = this.lines.map((line) => ({
            itemId: line.id,
            status: line.acknowledgedStatus || "Accepted",
            acknowledgedQuantity:
              line.acknowledgedQuantity ?? line.orderedQuantity,
            rejectionReason: line.rejectionReason ?? null,
          }));
          this.loading.set(false);
          if (checkStatus) this.check();
        },
        error: (e) => {
          this.error.set(apiError(e));
          this.loading.set(false);
        },
      });
  }
  check() {
    if (this.checking() || this.submitting()) return;
    this.checking.set(true);
    this.error.set("");
    this.api
      .acknowledgement(this.id())
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (ack) => {
          const confirmed =
            ack.state === "Confirmed" && this.ack()?.state !== "Confirmed";
          this.ack.set(ack);
          this.statusKnown.set(true);
          this.checking.set(false);
          if (confirmed) {
            this.changed.emit();
            this.load(false);
          }
        },
        error: (e) => {
          this.checking.set(false);
          const absent =
            e instanceof HttpErrorResponse &&
            e.status === 404 &&
            e.error?.code === "PurchaseOrderNotFound";
          this.statusKnown.set(absent);
          if (absent) this.ack.set(null);
          else
            this.error.set(
              apiError(e, "The acknowledgment status could not be checked."),
            );
        },
      });
  }
  setStatus(i: number) {
    const item = this.items[i];
    item.acknowledgedQuantity =
      item.status === "Rejected" ? 0 : this.lines[i].orderedQuantity;
    item.rejectionReason = null;
    delete item.scheduledDeliveryDate;
    delete item.scheduledShipDate;
  }
  valid() {
    return (
      this.items.length > 0 &&
      this.items.every(
        (row, i) =>
          Number.isInteger(row.acknowledgedQuantity) &&
          row.acknowledgedQuantity <= this.lines[i].orderedQuantity &&
          (row.status === "Rejected"
            ? row.acknowledgedQuantity === 0 && !!row.rejectionReason
            : row.acknowledgedQuantity > 0) &&
          (row.status !== "Backordered" ||
            (this.lines[i].backorderAllowed &&
              (row.scheduledShipDate || row.scheduledDeliveryDate))) &&
          (!row.scheduledShipDate ||
            !row.scheduledDeliveryDate ||
            row.scheduledShipDate <= row.scheduledDeliveryDate),
      )
    );
  }
  save() {
    if (
      !this.canSend() ||
      !this.valid() ||
      this.submitting() ||
      this.checking()
    )
      return;
    const rows = this.items.map((row) => ({
      ...row,
      scheduledShipDate: row.scheduledShipDate
        ? row.scheduledShipDate + "T00:00:00Z"
        : undefined,
      scheduledDeliveryDate: row.scheduledDeliveryDate
        ? row.scheduledDeliveryDate + "T00:00:00Z"
        : undefined,
      discountMultiplier: row.discountMultiplier?.trim() || undefined,
    }));
    this.submitting.set(true);
    this.error.set("");
    this.api
      .acknowledge(this.id(), rows)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (ack) => {
          this.ack.set(ack);
          this.submitting.set(false);
          this.changed.emit();
        },
        error: (e) => {
          this.submitting.set(false);
          if (
            e instanceof HttpErrorResponse &&
            e.status === 422 &&
            e.error?.state === "Rejected"
          )
            this.ack.set(e.error);
          else {
            this.error.set(
              apiError(
                e,
                "The submission outcome could not be confirmed. Check the acknowledgment status.",
              ),
            );
            if (!(e instanceof HttpErrorResponse) || e.status !== 400)
              this.statusKnown.set(false);
          }
        },
      });
  }
}
