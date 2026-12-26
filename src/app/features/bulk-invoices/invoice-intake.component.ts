import { HttpErrorResponse } from "@angular/common/http";
import {
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  output,
  signal,
} from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { RouterLink } from "@angular/router";
import { WorkspaceAccount } from "../../core/models/api.models";
import { IconComponent } from "../../shared/icon.component";
import {
  InvoiceApiService,
  InvoicePreview,
  InvoiceReceipt,
  InvoiceValidation,
  invoiceError,
} from "./invoice-api.service";
import { ValidationResultsComponent } from "./validation-results.component";

@Component({
  selector: "app-invoice-intake",
  imports: [RouterLink, IconComponent, ValidationResultsComponent],
  templateUrl: "./invoice-intake.component.html",
  styleUrl: "./invoices.css",
})
export class InvoiceIntakeComponent {
  readonly account = input.required<WorkspaceAccount>();
  readonly queued = output<void>();
  private readonly api = inject(InvoiceApiService);
  private readonly destroyRef = inject(DestroyRef);
  readonly mode = signal<"file" | "json">("file");
  readonly file = signal<File | null>(null);
  readonly json = signal("");
  readonly preview = signal<InvoicePreview | null>(null);
  readonly receipt = signal<InvoiceReceipt | null>(null);
  readonly busy = signal(false);
  readonly error = signal("");
  readonly needsPreview = signal(false);
  readonly results = computed(
    () => this.receipt()?.results ?? this.preview()?.results ?? [],
  );
  readonly skipped = computed(
    () => this.results().filter((row) => !row.isValid).length,
  );
  readonly canPreview = computed(
    () =>
      !this.busy() &&
      (this.mode() === "file" ? !!this.file() : !!this.json().trim()),
  );

  edit(): void {
    this.preview.set(null);
    this.receipt.set(null);
    this.needsPreview.set(false);
    this.error.set("");
  }

  newBatch(): void {
    this.edit();
    this.file.set(null);
    this.json.set("");
  }

  selectFile(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0];
    this.edit();
    this.file.set(null);
    if (!file) return;
    if (!/\.(xlsx|csv|json)$/i.test(file.name))
      this.error.set("Choose an Excel (.xlsx), CSV or JSON file.");
    else if (!file.size || file.size > 4 * 1024 * 1024)
      this.error.set("Choose a nonempty file of 4 MiB or less.");
    else this.file.set(file);
  }

  validate(): void {
    if (!this.canPreview()) return;
    this.edit();
    const id = this.account().id;
    let request;
    if (this.mode() === "file") {
      request = this.api.importFile(id, this.file()!);
    } else {
      let data: unknown;
      try {
        data = JSON.parse(this.json());
      } catch {
        this.error.set(
          "The JSON could not be read. Check quotes, commas and brackets.",
        );
        return;
      }
      const entries =
        data &&
        typeof data === "object" &&
        "invoices" in data &&
        Object.keys(data).length === 1
          ? data.invoices
          : data;
      if (
        !Array.isArray(entries) ||
        entries.length === 0 ||
        entries.length > 500
      ) {
        this.error.set(
          "Provide 1–500 invoices in an array or an object containing only an invoices array.",
        );
        return;
      }
      request = this.api.preview(id, entries);
    }
    this.busy.set(true);
    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (preview) => {
        this.preview.set(preview);
        this.busy.set(false);
      },
      error: (error) => {
        this.error.set(
          invoiceError(error, "The invoices could not be validated."),
        );
        this.busy.set(false);
      },
    });
  }

  submit(): void {
    const preview = this.preview();
    if (
      !preview?.invoices.length ||
      this.receipt() ||
      this.busy() ||
      this.needsPreview()
    )
      return;
    this.busy.set(true);
    this.error.set("");
    this.api
      .submit(preview.vendorAccountId, preview.invoices)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (receipt) => {
          this.showReceipt(preview, receipt);
          if (receipt.submissionId) this.queued.emit();
        },
        error: (error) => {
          if (
            error instanceof HttpErrorResponse &&
            error.status === 422 &&
            Array.isArray(error.error?.results)
          ) {
            this.showReceipt(preview, error.error);
          } else {
            this.busy.set(false);
            this.needsPreview.set(true);
            this.error.set(
              error instanceof HttpErrorResponse &&
                (error.status === 0 || error.status >= 500)
                ? "Queueing could not be confirmed. Refresh submission history before previewing this batch again."
                : invoiceError(
                    error,
                    "The batch could not be queued. Preview it again.",
                  ),
            );
          }
        },
      });
  }

  private showReceipt(preview: InvoicePreview, receipt: InvoiceReceipt): void {
    // Submit revalidates the valid subset. Restore its original input positions for the operator.
    const submittedRows = preview.results.filter((row) => row.isValid);
    const byInput = new Map<number, InvoiceValidation>();
    for (const row of receipt.results) {
      const original = submittedRows[row.inputNumber - 1];
      if (original)
        byInput.set(original.inputNumber, {
          ...row,
          inputNumber: original.inputNumber,
        });
    }
    this.receipt.set({
      ...receipt,
      results: preview.results.map(
        (row) => byInput.get(row.inputNumber) ?? row,
      ),
    });
    this.busy.set(false);
  }
}
