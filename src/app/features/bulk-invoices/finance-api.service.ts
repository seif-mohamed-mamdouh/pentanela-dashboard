import { HttpClient, HttpErrorResponse } from "@angular/common/http";
import { Injectable, inject } from "@angular/core";
import { apiError } from "../../core/utils/api-error";
import { InvoiceWorkflow } from "./invoice-api.service";

export interface Money {
  currencyAmount: number;
  currencyCode: string;
}
export interface InvoiceHeader {
  invoiceIdentifier: string;
  invoiceNumber: string;
  status: string;
  invoiceType: string;
  issueDate: string;
  dueDate?: string;
  amount: Money;
  purchaseOrderNumbers: string[];
  shipmentIdentifiers: string[];
}
export interface Deduction {
  invoiceNumber?: string;
  description?: string;
  invoiceIssueDate?: string;
  invoiceType?: string;
  totalAmount?: Money;
  netAmountPaid?: Money;
  withholdingAmount?: Money;
  termsDiscounts: Money[];
}
export interface DeductionPage {
  startDate: string;
  endDate: string;
  paymentId?: string;
  paymentNumber?: string;
  paymentDate?: string;
  paymentStatus?: string;
  deductions: Deduction[];
  next?: {
    remittanceToken?: string;
    paymentId?: string;
    lineItemToken?: string;
  };
}
export interface MissingPage {
  shippedAfter: string;
  shippedBefore: string;
  graceDays: number;
  checkedAt: string;
  nextToken?: string;
  alerts: {
    shipmentIdentifier: string;
    purchaseOrderNumber?: string;
    shippedAt: string;
    reason: "NoMatchingInvoice" | "OnlyRejectedInvoices";
  }[];
}
export interface AmazonResult<T> {
  amazonResponse?: T;
  amazonHttpStatus: number;
  amazonRequestId?: string;
  transactionId?: string;
  transactionStatus?: string;
  amazonErrors?: { code: string; message: string; details?: string }[];
}
interface PaymentHeader {
  uniquePaymentId: string;
  paymentNumber?: string;
  paymentDate?: string;
  remittanceStatus?: string;
  paymentAmount?: Money;
}
export interface FinanceDetail {
  invoiceHeader?: Record<string, unknown>;
  remittanceHeader?: Record<string, unknown>;
  invoiceItems?: Record<string, unknown>[];
  remittanceItems?: Record<string, unknown>[];
  nextTokenForLineItems?: string;
}
export interface CustomerDocument {
  purchaseOrderNumber: string;
  content?: string;
}
export interface CustomerPage {
  invoices?: CustomerDocument[];
  customerInvoices?: CustomerDocument[];
  pagination?: { nextToken?: string };
}
export type Params = Record<string, string>;

export function financeError(error: unknown) {
  if (
    error instanceof HttpErrorResponse &&
    error.status !== 429 &&
    Array.isArray(error.error?.amazonErrors)
  ) {
    const messages = error.error.amazonErrors
      .map((item: { message?: string }) => item.message)
      .filter(Boolean)
      .join(" ");
    if (messages) return messages.slice(0, 600);
  }
  return apiError(error, "Amazon finance data could not be retrieved.");
}

@Injectable({ providedIn: "root" })
export class FinanceApi {
  private readonly http = inject(HttpClient);
  private get<T>(id: string, path: string, params: Params = {}) {
    return this.http.get<T>("/api/vendor/invoices/" + path, {
      params: { ...params, vendorAccountId: id },
      cache: "no-store",
    });
  }
  history(id: string, params: Params) {
    return this.get<{ invoices: InvoiceHeader[]; nextToken?: string }>(
      id,
      "amazon/history",
      params,
    );
  }
  remittances(id: string, params: Params) {
    return this.get<
      AmazonResult<{ remittances?: PaymentHeader[]; nextToken?: string }>
    >(id, "remittances", params);
  }
  deductions(id: string, params: Params) {
    return this.get<DeductionPage>(id, "deductions", params);
  }
  missing(id: string, params: Params) {
    return this.get<MissingPage>(id, "missing-alerts", params);
  }
  detail(
    id: string,
    kind: "invoices" | "remittances",
    identifier: string,
    cursor?: string,
  ) {
    const params: Params = cursor ? { nextTokenForLineItems: cursor } : {};
    if (kind === "invoices") params["invoiceIdentifier"] = identifier;
    return this.get<AmazonResult<FinanceDetail>>(
      id,
      kind === "invoices"
        ? "amazon/detail"
        : "remittances/" + encodeURIComponent(identifier),
      params,
    );
  }
  transaction(
    id: string,
    transaction: string,
    workflow: InvoiceWorkflow,
    version: string,
  ) {
    return this.get<AmazonResult<unknown>>(
      id,
      "transactions/" + encodeURIComponent(transaction),
      { workflow, version },
    );
  }
  customers(id: string, params: Params) {
    return this.get<AmazonResult<CustomerPage & { payload?: CustomerPage }>>(
      id,
      "direct-fulfillment/customer-invoices",
      params,
    );
  }
  customer(id: string, po: string, version: string) {
    return this.get<
      AmazonResult<CustomerDocument & { payload?: CustomerDocument }>
    >(id, "direct-fulfillment/customer-invoices/" + encodeURIComponent(po), {
      version,
    });
  }
}
