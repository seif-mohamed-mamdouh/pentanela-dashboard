import { Component, computed, input } from "@angular/core";
import { saveDownload } from "../../core/utils/api-error";
import { InvoiceValidation } from "./invoice-api.service";

@Component({
  selector: "app-invoice-issues",
  styleUrl: "./invoices.css",
  template: ` @if (invalid().length) {
    <div
      class="issue-list"
      tabindex="0"
      role="region"
      aria-label="Invoice validation issues"
    >
      @for (row of invalid(); track row.inputNumber) {
        <div class="issue-row">
          <strong
            >Input {{ row.inputNumber }}
            @if (row.invoiceNumber) {
              · {{ row.invoiceNumber }}
            }
          </strong>
          <ul>
            @for (issue of row.errors; track $index) {
              <li>
                <code>{{ issue.path }}</code> {{ issue.message }}
              </li>
            }
          </ul>
        </div>
      }
    </div>
    <button class="text-button mt-2" type="button" (click)="download()">
      Download issues (.json)
    </button>
  }`,
})
export class ValidationResultsComponent {
  readonly results = input.required<InvoiceValidation[]>();
  readonly invalid = computed(() =>
    this.results().filter((row) => !row.isValid),
  );
  download(): void {
    const report = new Blob([JSON.stringify(this.invalid(), null, 2)], {
      type: "application/json",
    });
    saveDownload(report, "invoice-validation-issues.json");
  }
}
