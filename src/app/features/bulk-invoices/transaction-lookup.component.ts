import {
  Component,
  DestroyRef,
  OnInit,
  inject,
  input,
  signal,
} from "@angular/core";
import { FormsModule } from "@angular/forms";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { FinanceApi, AmazonResult, financeError } from "./finance-api.service";
import { InvoiceWorkflow } from "./invoice-api.service";

@Component({
  selector: "app-transaction-lookup",
  imports: [FormsModule],
  template: ` <form #form="ngForm" (ngSubmit)="check()">
      <fieldset [disabled]="busy()">
        <div class="form-grid">
          <label class="form-field"
            >Transaction ID<input
              name="transactionId"
              [(ngModel)]="id"
              required
              maxlength="256"
          /></label>
          <label class="form-field"
            >Invoice workflow<select name="workflow" [(ngModel)]="workflow">
              <option value="DirectFulfillment">Direct Fulfillment</option>
              <option value="RetailProcurement">Retail Procurement</option>
            </select></label
          >
          @if (workflow === "DirectFulfillment") {
            <label class="form-field"
              >Amazon API version<select name="version" [(ngModel)]="version">
                <option>v1</option>
                <option>2021-12-28</option>
              </select></label
            >
          }
        </div>
        <button class="primary-button" [disabled]="form.invalid || busy()">
          {{ busy() ? "Checking…" : "Check Amazon transaction" }}
        </button>
      </fieldset>
    </form>
    @if (error()) {
      <p class="inline-error" role="alert">{{ error() }}</p>
    }
    @if (result(); as r) {
      <div class="section-note" role="status">
        <b>{{ r.transactionStatus || "Status unavailable" }}</b> ·
        {{ r.transactionId || checkedId }}
        @for (issue of r.amazonErrors; track $index) {
          <p>{{ issue.code }} · {{ issue.message }} {{ issue.details }}</p>
        }
      </div>
    }`,
})
export class TransactionLookupComponent implements OnInit {
  readonly initialId = input("");
  readonly initialWorkflow = input<InvoiceWorkflow>("DirectFulfillment");
  ngOnInit() {
    this.id = this.initialId();
    this.workflow = this.initialWorkflow();
  }
  readonly accountId = input.required<string>();
  private readonly api = inject(FinanceApi);
  private readonly destroy = inject(DestroyRef);
  id = "";
  checkedId = "";
  workflow: InvoiceWorkflow = "DirectFulfillment";
  version = "v1";
  readonly result = signal<AmazonResult<unknown> | null>(null);
  readonly busy = signal(false);
  readonly error = signal("");
  check() {
    if (!this.id.trim() || this.busy()) return;
    this.busy.set(true);
    this.error.set("");
    this.result.set(null);
    this.checkedId = this.id.trim();
    this.api
      .transaction(
        this.accountId(),
        this.checkedId,
        this.workflow,
        this.workflow === "RetailProcurement" ? "v1" : this.version,
      )
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (r) => {
          this.result.set(r);
          this.busy.set(false);
        },
        error: (e) => {
          this.error.set(financeError(e));
          this.busy.set(false);
        },
      });
  }
}
