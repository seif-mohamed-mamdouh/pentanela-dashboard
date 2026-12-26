import { HttpClient, HttpErrorResponse } from "@angular/common/http";
import { inject, Injectable } from "@angular/core";
import { apiError } from "../../core/utils/api-error";

export type InvoiceWorkflow = "DirectFulfillment" | "RetailProcurement";
export const workflowLabel = (workflow?: InvoiceWorkflow) =>
  workflow === "RetailProcurement"
    ? "Retail Procurement"
    : "Direct Fulfillment";
export interface InvoiceValidation {
  inputNumber: number;
  invoiceNumber: string | null;
  isValid: boolean;
  errors: { path: string; message: string }[];
}
interface ValidInvoice {
  invoiceNumber: string;
  invoiceTotal: { amount: string; currencyCode: string };
}
export interface InvoicePreview {
  vendorAccountId: string;
  results: InvoiceValidation[];
  invoices: ValidInvoice[];
}
export interface InvoiceReceipt {
  submissionId: string | null;
  queuedCount: number;
  results: InvoiceValidation[];
}

const dispatchLabels = {
  Queued: "Queued",
  Sending: "Sending",
  RetryScheduled: "Retry scheduled",
  RetryAvailable: "Retry available",
  Rejected: "Rejected",
  Split: "Split into smaller requests",
  Accepted: "Accepted by Amazon",
  ValidationSucceeded: "Validation succeeded",
  ValidationFailed: "Validation failed",
  ValidationUnconfirmed: "Validation unconfirmed",
  Uncertain: "Acceptance uncertain",
};
type DispatchState = keyof typeof dispatchLabels;
export function stateLabel(state: string): string {
  return dispatchLabels[state as DispatchState] ?? state;
}

export interface SubmissionSummary {
  submissionId: string;
  vendorAccountId: string;
  vendorCode?: string;
  marketplaceId?: string;
  workflow?: InvoiceWorkflow;
  correctsSubmissionId?: string;
  isSandbox: boolean;
  createdAtUtc: string;
  invoiceCount: number;
  requestsByStatus: Partial<Record<DispatchState, number>>;
}
export interface RequestResult {
  checkedAtUtc: string;
  httpStatus: number | null;
  requestId: string | null;
  outcome: string | null;
  amazonResponse?: unknown;
  rateLimit?: string;
  errors: { code: string; message: string; details: string | null }[];
}
export interface InvoiceRequest {
  requestId: string;
  splitFromRequestId: string | null;
  status: DispatchState;
  invoiceNumbers: string[];
  amazonTransactionId: string | null;
  amazonTransactionStatus: string | null;
  submittedAtUtc: string | null;
  nextCheckAtUtc: string | null;
  submitAttempts: RequestResult[];
  latestStatusCheck: RequestResult | null;
}
export interface SubmissionStatus {
  submission: SubmissionSummary;
  requests: InvoiceRequest[];
}
export interface SubmissionDetail {
  status: SubmissionStatus;
  results: InvoiceValidation[];
  invoices: unknown[];
}
export function isProcessing(state: DispatchState): boolean {
  return ["Queued", "Sending", "RetryScheduled", "Accepted"].includes(state);
}
export function invoiceError(error: unknown, fallback: string): string {
  if (error instanceof HttpErrorResponse && error.status === 413) {
    return "This batch exceeds the request size limit. Split it into smaller batches and preview each one.";
  }
  if (error instanceof HttpErrorResponse && [403, 404].includes(error.status)) {
    return "Invoice access is unavailable. Check the vendor account or ask an administrator for invoice access.";
  }
  return apiError(error, fallback);
}

@Injectable({ providedIn: "root" })
export class InvoiceApiService {
  private readonly http = inject(HttpClient);
  private readonly invoices = "/api/vendor/invoices";
  private readonly base = this.invoices + "/bulk";

  importFile(vendorAccountId: string, file: File) {
    const form = new FormData();
    form.append("vendorAccountId", vendorAccountId);
    form.append("file", file);
    return this.http.post<InvoicePreview>(this.base + "/import", form);
  }
  preview(vendorAccountId: string, invoices: unknown[]) {
    return this.http.post<InvoicePreview>(this.base + "/preview", {
      vendorAccountId,
      invoices,
    });
  }
  submit(vendorAccountId: string, invoices: unknown[]) {
    return this.http.post<InvoiceReceipt>(
      this.invoices + "/direct-fulfillment/submit",
      { vendorAccountId, invoices },
    );
  }
  retail(vendorAccountId: string, invoices: unknown[]) {
    return this.http.post<InvoiceReceipt>(this.invoices + "/submit", {
      vendorAccountId,
      invoices,
    });
  }
  correct(
    vendorAccountId: string,
    previousSubmissionId: string,
    invoice: unknown,
    amazonInvoiceIdentifier?: string,
  ) {
    return this.http.post<InvoiceReceipt>(this.invoices + "/corrections", {
      vendorAccountId,
      previousSubmissionId,
      invoice,
      amazonInvoiceIdentifier,
    });
  }
  history(
    vendorAccountId: string,
    skip: number,
    take: number,
    workflow?: InvoiceWorkflow,
  ) {
    return this.http.get<SubmissionSummary[]>(this.invoices + "/history", {
      params: workflow
        ? { vendorAccountId, skip, take, workflow }
        : { vendorAccountId, skip, take },
      cache: "no-store",
    });
  }
  detail(id: string) {
    return this.http.get<SubmissionDetail>(
      this.base + "/" + encodeURIComponent(id),
      { cache: "no-store" },
    );
  }
  status(id: string) {
    return this.http.get<SubmissionStatus>(
      this.base + "/" + encodeURIComponent(id) + "/status",
      { cache: "no-store" },
    );
  }
  retry(id: string) {
    return this.http.post<SubmissionStatus>(
      this.base + "/" + encodeURIComponent(id) + "/retry",
      {},
    );
  }
}
