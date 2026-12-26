import {
  Component,
  DestroyRef,
  OnInit,
  inject,
  input,
  output,
  signal,
} from "@angular/core";
import { JsonPipe, KeyValuePipe } from "@angular/common";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { FinanceApi, FinanceDetail, financeError } from "./finance-api.service";

@Component({
  selector: "app-finance-detail",
  imports: [KeyValuePipe, JsonPipe],
  styleUrl: "./invoices.css",
  template: ` <section class="panel workflow-panel">
    <div class="panel-heading">
      <h2>
        {{
          kind() === "invoices" ? "Amazon invoice detail" : "Remittance detail"
        }}
      </h2>
      <button class="secondary-button" (click)="closed.emit()">
        Close detail
      </button>
    </div>
    <p class="ref">{{ recordId() }}</p>
    @if (loading()) {
      <p role="status" class="section-note">Loading details…</p>
    }
    @if (error()) {
      <p role="alert" class="inline-error">
        {{ error() }}
        <button
          class="text-button"
          [disabled]="loading()"
          (click)="load(cursor)"
        >
          Retry detail
        </button>
      </p>
    }
    @if (page(); as result) {
      <dl class="operating-facts">
        @for (
          entry of result.invoiceHeader || result.remittanceHeader | keyvalue;
          track entry.key
        ) {
          @if (scalar(entry.value)) {
            <div>
              <dt>{{ label(entry.key) }}</dt>
              <dd>{{ entry.value }}</dd>
            </div>
          }
        }
      </dl>
      <h3 class="mt-4">Line items</h3>
      @for (
        line of result.invoiceItems || result.remittanceItems;
        track $index
      ) {
        <details class="format-help">
          <summary>
            Line {{ $index + 1 }}
            @if (line["invoiceNumber"] || line["description"]) {
              · {{ line["invoiceNumber"] || line["description"] }}
            }
          </summary>
          <dl class="details-list">
            @for (entry of line | keyvalue; track entry.key) {
              <div>
                <dt>{{ label(entry.key) }}</dt>
                <dd>
                  @if (scalar(entry.value)) {
                    {{ entry.value }}
                  } @else {
                    <pre>{{ entry.value | json }}</pre>
                  }
                </dd>
              </div>
            }
          </dl>
        </details>
      } @empty {
        <p class="section-note">No line items on this page.</p>
      }
      <details class="format-help">
        <summary>Amazon response data</summary>
        <pre tabindex="0">{{ result | json }}</pre>
      </details>
      @if (result.nextTokenForLineItems) {
        <button
          class="secondary-button mt-4"
          [disabled]="loading()"
          (click)="load(result.nextTokenForLineItems)"
        >
          Next line items
        </button>
      }
    }
  </section>`,
})
export class FinanceDetailComponent implements OnInit {
  readonly accountId = input.required<string>();
  readonly recordId = input.required<string>();
  readonly kind = input.required<"invoices" | "remittances">();
  readonly closed = output<void>();
  private readonly api = inject(FinanceApi);
  private readonly destroy = inject(DestroyRef);
  readonly page = signal<FinanceDetail | null>(null);
  readonly loading = signal(false);
  readonly error = signal("");
  cursor?: string;
  ngOnInit() {
    this.load();
  }
  scalar(v: unknown) {
    return v != null && typeof v !== "object";
  }
  label(key: string) {
    return (key[0].toUpperCase() + key.slice(1)).replace(
      /([a-z])([A-Z])/g,
      "$1 $2",
    );
  }
  load(token?: string) {
    this.loading.set(true);
    this.error.set("");
    this.cursor = token;
    this.api
      .detail(this.accountId(), this.kind(), this.recordId(), token)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (r) => {
          this.page.set(r.amazonResponse ?? null);
          this.loading.set(false);
        },
        error: (e) => {
          this.error.set(financeError(e));
          this.loading.set(false);
        },
      });
  }
}
