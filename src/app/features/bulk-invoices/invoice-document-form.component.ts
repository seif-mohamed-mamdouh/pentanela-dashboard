import { HttpErrorResponse } from "@angular/common/http";
import {
  Component,
  DestroyRef,
  OnInit,
  inject,
  input,
  output,
  signal,
} from "@angular/core";
import { FormsModule } from "@angular/forms";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { RouterLink } from "@angular/router";
import {
  InvoiceApiService,
  InvoiceReceipt,
  invoiceError,
} from "./invoice-api.service";
import { ValidationResultsComponent } from "./validation-results.component";

interface InvoiceDocument {
  id?: string;
  invoiceNumber?: string;
  invoiceType?: string;
  invoiceTotal?: { amount?: string; currencyCode?: string };
}

@Component({
  selector: "app-invoice-document-form",
  imports: [FormsModule, RouterLink, ValidationResultsComponent],
  styleUrl: "./invoices.css",
  template: ` <section class="panel workflow-panel">
    <div class="panel-heading">
      <h2>
        {{
          previous() ? "Correct an invoice" : "Retail invoices and credit notes"
        }}
      </h2>
    </div>
    @if (!review() && !receipt()) {
      @if (!previous()) {
        <div class="form-field mb-4">
          <label for="retail-json-file">Load a retail JSON file</label>
          <input
            id="retail-json-file"
            type="file"
            accept=".json,application/json"
            aria-describedby="retail-file-help"
            [disabled]="readingFile()"
            (change)="loadFile($event)"
          />
          <small id="retail-file-help"
            >Choose an Amazon document export up to 4 MiB, or paste its contents
            below.</small
          >
        </div>
      }
      <label class="form-field"
        >{{ previous() ? "Corrected invoice JSON" : "Retail invoice JSON" }}
        <textarea
          rows="7"
          [(ngModel)]="source"
          [disabled]="readingFile()"
          spellcheck="false"
          [attr.aria-describedby]="'document-help'"
        ></textarea>
      </label>
      <p id="document-help" class="section-note">
        {{
          previous()
            ? "Supply one revised Amazon document with the original invoice number and document type."
            : "Use an array of up to 500 documents, or an object with an invoices array. Each document uses id, date and invoiceType (Invoice or CreditNote)."
        }}
      </p>
      @if (previous()) {
        <label class="form-field workflow-choice"
          >Amazon invoice identifier
          <input [(ngModel)]="identifier" maxlength="256" /><small
            >Required when Amazon finance must verify the rejection.</small
          ></label
        >
      }
      <button
        class="primary-button"
        [disabled]="readingFile() || !source.trim()"
        (click)="prepare()"
      >
        {{ readingFile() ? "Reading file…" : "Review documents" }}
      </button>
    }
    @if (review(); as rows) {
      <div
        class="table-scroller"
        tabindex="0"
        role="region"
        aria-label="Documents to submit"
      >
        <table>
          <thead>
            <tr>
              <th>Document number</th>
              <th>Type</th>
              <th>Total</th>
            </tr>
          </thead>
          <tbody>
            @for (row of rows; track $index) {
              <tr>
                <td>{{ row.id || row.invoiceNumber || "Missing number" }}</td>
                <td>{{ row.invoiceType || "Invoice" }}</td>
                <td>
                  {{ row.invoiceTotal?.amount ?? "Unspecified" }}
                  {{ row.invoiceTotal?.currencyCode }}
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      <p class="section-note">
        The server validates each document and queues eligible invoices for
        Amazon.
      </p>
      <div class="action-row">
        <button
          class="primary-button"
          [disabled]="busy() || uncertain()"
          (click)="submit()"
        >
          {{
            busy()
              ? "Queuing…"
              : previous()
                ? "Queue correction"
                : "Queue retail documents"
          }}
        </button>
        <button class="text-button" [disabled]="busy()" (click)="edit()">
          Edit documents
        </button>
      </div>
    }
    @if (receipt(); as r) {
      <p class="batch-summary" role="status">
        <strong>{{ r.queuedCount }} queued</strong> ·
        {{ r.results.length - r.queuedCount }} skipped
      </p>
      <app-invoice-issues [results]="r.results" />
      <div class="action-row mt-4">
        @if (r.submissionId) {
          <a
            class="primary-button"
            [routerLink]="['/bulk-invoices', r.submissionId]"
            >View submission</a
          >
        }
        @if (r.submissionId && skippedDocuments.length) {
          <button class="secondary-button" (click)="editSkipped()">
            Edit skipped documents
          </button>
        }
        @if (!r.submissionId || !previous()) {
          <button class="secondary-button" (click)="again()">
            {{ r.submissionId ? "Start another submission" : "Edit documents" }}
          </button>
        }
      </div>
    }
    @if (error()) {
      <p class="inline-error" role="alert">{{ error() }}</p>
    }
  </section>`,
})
export class InvoiceDocumentFormComponent implements OnInit {
  readonly accountId = input.required<string>();
  readonly previous = input<string>();
  readonly original = input<unknown>();
  readonly queued = output<void>();
  private readonly api = inject(InvoiceApiService);
  private readonly destroy = inject(DestroyRef);
  readonly review = signal<InvoiceDocument[] | null>(null);
  readonly busy = signal(false);
  readonly error = signal("");
  readonly receipt = signal<InvoiceReceipt | null>(null);
  readonly uncertain = signal(false);
  readonly readingFile = signal(false);
  skippedDocuments: InvoiceDocument[] = [];
  source = "";
  identifier = "";
  ngOnInit() {
    if (this.original()) this.source = JSON.stringify(this.original(), null, 2);
  }
  async loadFile(event: Event) {
    const control = event.target as HTMLInputElement;
    const file = control.files?.[0];
    if (!file) return;
    control.value = "";
    if (file.size > 4 * 1024 * 1024) {
      this.error.set("Choose a JSON file of 4 MiB or less.");
      return;
    }
    this.readingFile.set(true);
    this.error.set("");
    try {
      const source = await file.text();
      if (this.destroy.destroyed) return;
      this.source = source;
      this.prepare();
    } catch {
      this.error.set(
        "This file could not be read. Choose it again or paste its contents.",
      );
    } finally {
      this.readingFile.set(false);
    }
  }
  editSkipped() {
    this.source = JSON.stringify(this.skippedDocuments, null, 2);
    this.edit();
    this.receipt.set(null);
  }
  edit() {
    this.error.set("");
    this.review.set(null);
    this.uncertain.set(false);
  }
  again() {
    if (this.receipt()?.submissionId) this.source = "";
    this.edit();
    this.receipt.set(null);
  }
  prepare() {
    this.error.set("");
    try {
      const parsed = JSON.parse(this.source);
      const rows = this.previous()
        ? [parsed]
        : Array.isArray(parsed)
          ? parsed
          : parsed?.invoices;
      if (
        !Array.isArray(rows) ||
        !rows.length ||
        rows.length > 500 ||
        rows.some((v) => !v || typeof v !== "object" || Array.isArray(v))
      ) {
        this.error.set(
          this.previous()
            ? "Supply a single corrected invoice object."
            : "Supply an array of 1 to 500 invoice objects.",
        );
        return;
      }
      this.review.set(rows);
    } catch {
      this.error.set(
        "The invoice JSON could not be read. Check quotes, commas and brackets.",
      );
    }
  }
  submit() {
    const rows = this.review();
    const previous = this.previous();
    if (!rows || this.busy() || this.uncertain()) return;
    this.busy.set(true);
    this.error.set("");
    const request = previous
      ? this.api.correct(
          this.accountId(),
          previous,
          rows[0],
          this.identifier.trim() || undefined,
        )
      : this.api.retail(this.accountId(), rows);
    request.pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (result) => this.finish(result),
      error: (e) => {
        if (
          e instanceof HttpErrorResponse &&
          e.status === 422 &&
          Array.isArray(e.error?.results)
        )
          this.finish(e.error);
        else {
          this.busy.set(false);
          const uncertain =
            e instanceof HttpErrorResponse &&
            (e.status === 0 || e.status >= 500);
          this.uncertain.set(uncertain);
          this.error.set(
            uncertain
              ? "Submission could not be confirmed. Check submission history before trying again."
              : invoiceError(e, "The documents could not be queued."),
          );
        }
      },
    });
  }
  private finish(result: InvoiceReceipt) {
    const documents = this.review() ?? [];
    const skipped = new Set(
      result.results
        .filter((row) => !row.isValid)
        .map((row) => row.inputNumber),
    );
    this.skippedDocuments = documents.filter((_, i) => skipped.has(i + 1));
    this.busy.set(false);
    this.review.set(null);
    this.receipt.set(result);
    if (result.submissionId) this.queued.emit();
  }
}
