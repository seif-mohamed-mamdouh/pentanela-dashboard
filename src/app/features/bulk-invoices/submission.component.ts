import { DatePipe, JsonPipe } from "@angular/common";
import { HttpErrorResponse } from "@angular/common/http";
import {
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
} from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { ActivatedRoute, Router, RouterLink } from "@angular/router";
import { Subscription } from "rxjs";
import { VendorAccountsService } from "../../core/services/vendor-accounts.service";
import { VendorContextService } from "../../core/state/vendor-context.service";
import { IconComponent } from "../../shared/icon.component";
import {
  InvoiceApiService,
  InvoiceRequest,
  SubmissionDetail,
  SubmissionStatus,
  invoiceError,
  isProcessing,
  stateLabel,
  workflowLabel,
} from "./invoice-api.service";
import { InvoiceDocumentFormComponent } from "./invoice-document-form.component";
import { TransactionLookupComponent } from "./transaction-lookup.component";
import { ValidationResultsComponent } from "./validation-results.component";

@Component({
  imports: [
    DatePipe,
    JsonPipe,
    RouterLink,
    IconComponent,
    ValidationResultsComponent,
    InvoiceDocumentFormComponent,
    TransactionLookupComponent,
  ],
  styleUrl: "./invoices.css",
  templateUrl: "./submission.component.html",
})
export class SubmissionComponent {
  private readonly api = inject(InvoiceApiService);
  private readonly router = inject(Router);
  private readonly vendors = inject(VendorAccountsService);
  private readonly context = inject(VendorContextService);
  private readonly destroyRef = inject(DestroyRef);
  private accountId = this.context.selected()?.id;
  private id = "";
  private request?: Subscription;
  private timer?: ReturnType<typeof setTimeout>;

  readonly detail = signal<SubmissionDetail | null>(null);
  readonly status = signal<SubmissionStatus | null>(null);
  readonly busy = signal(false);
  readonly error = signal("");
  readonly feedback = signal("");
  readonly workflowLabel = workflowLabel;
  readonly correction = signal("");
  readonly transaction = signal("");
  readonly showPayload = signal(false);
  readonly account = computed(() =>
    this.vendors
      .accounts()
      .find((v) => v.id === this.status()?.submission.vendorAccountId),
  );
  readonly processing = computed(
    () =>
      this.status()?.requests.some((row) => isProcessing(row.status)) ?? false,
  );
  readonly retryable = computed(
    () =>
      this.status()?.requests.some(
        (row) =>
          row.status === "RetryAvailable" &&
          row.nextCheckAtUtc &&
          Date.parse(row.nextCheckAtUtc) <= Date.now(),
      ) ?? false,
  );
  readonly label = stateLabel;

  constructor() {
    inject(ActivatedRoute)
      .paramMap.pipe(takeUntilDestroyed())
      .subscribe((params) => {
        this.stop();
        this.id = params.get("submissionId")!;
        this.detail.set(null);
        this.status.set(null);
        this.feedback.set("");
        this.showPayload.set(false);
        this.correction.set("");
        this.transaction.set("");
        this.refresh();
      });
    this.destroyRef.onDestroy(() => this.stop());
    effect(() => {
      const selected = this.context.selected()?.id;
      if (selected !== this.accountId) {
        this.stop();
        void this.router.navigateByUrl("/bulk-invoices");
        return;
      }
      // Restore the working account when a saved submission link is opened or reloaded.
      const vendor = this.account();
      if (vendor && selected !== vendor.id) {
        this.accountId = vendor.id;
        this.context.choose(vendor);
      }
    });
  }

  refresh(): void {
    this.stop();
    this.busy.set(true);
    this.error.set("");
    if (!this.detail()) {
      this.request = this.api.detail(this.id).subscribe({
        next: (detail) => {
          this.detail.set(detail);
          this.update(detail.status);
        },
        error: (error) => this.failed(error),
      });
    } else {
      this.request = this.api.status(this.id).subscribe({
        next: (status) => this.update(status),
        error: (error) => this.failed(error),
      });
    }
  }

  retry(): void {
    if (
      this.busy() ||
      !this.retryable() ||
      !this.account()?.isActive ||
      this.error()
    )
      return;
    this.stop();
    this.busy.set(true);
    this.feedback.set("");
    this.request = this.api.retry(this.id).subscribe({
      next: (status) => {
        this.feedback.set("Eligible requests were queued again.");
        this.update(status);
      },
      error: (error) => {
        if (error instanceof HttpErrorResponse && error.status === 409) {
          this.feedback.set(invoiceError(error, "The request state changed."));
          this.refresh();
        } else {
          this.failed(error);
        }
      },
    });
  }

  original(number: string): unknown {
    return this.detail()?.invoices.find(
      (v) =>
        v &&
        typeof v === "object" &&
        (("id" in v && v.id === number) ||
          ("invoiceNumber" in v && v.invoiceNumber === number)),
    );
  }

  guidance(row: InvoiceRequest): string {
    switch (row.status) {
      case "Accepted":
        return "Amazon received this request. Transaction validation is pending.";
      case "Uncertain":
      case "ValidationUnconfirmed":
      case "ValidationFailed":
        return "Check the Amazon transaction and invoice history before correcting this document.";
      case "Rejected":
        return "Review the errors below and submit the corrected invoices in a new batch.";
      case "Split":
        return "Follow the smaller requests in this submission for their results.";
      case "ValidationSucceeded":
        return "Amazon validated this request. Open Amazon finance to review payment records.";
      default:
        return "";
    }
  }

  private update(status: SubmissionStatus): void {
    this.status.set(status);
    this.busy.set(false);
    const delays = status.requests
      .filter((row) => row.status === "RetryAvailable" && row.nextCheckAtUtc)
      .map((row) => Date.parse(row.nextCheckAtUtc!) - Date.now())
      .filter((delay) => delay > 0);
    if (this.processing()) delays.push(6000);
    if (delays.length)
      this.timer = setTimeout(
        () => this.refresh(),
        Math.min(...delays, 2_147_483_647),
      );
  }

  private failed(error: unknown): void {
    this.busy.set(false);
    if (
      error instanceof HttpErrorResponse &&
      [403, 404].includes(error.status)
    ) {
      this.detail.set(null);
      this.status.set(null);
    }
    this.error.set(
      invoiceError(
        error,
        "The submission could not be refreshed. Check its latest status before retrying.",
      ),
    );
  }

  private stop(): void {
    clearTimeout(this.timer);
    this.request?.unsubscribe();
  }
}
