import { DatePipe, DecimalPipe } from "@angular/common";
import { Component, effect, inject, input, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { AuthService } from "../../core/auth/auth.service";
import { VendorAccountsService } from "../../core/services/vendor-accounts.service";
import { apiError } from "../../core/utils/api-error";
import { CatalogAccountComponent } from "../../shared/catalog-account.component";
import {
  MonitorStatus,
  SalesAlert,
  SalesAlertsApi,
} from "./sales-alerts-api.service";
import { SalesCostsComponent } from "./sales-costs.component";

@Component({
  selector: "app-sales-monitor",
  imports: [FormsModule, DatePipe, DecimalPipe, SalesCostsComponent],
  templateUrl: "./sales-monitor.component.html",
})
export class SalesMonitorComponent {
  readonly id = input.required<string>();
  readonly isAdmin = inject(AuthService).isAdmin;
  private readonly api = inject(SalesAlertsApi);
  readonly revision = signal(0);
  readonly monitor = signal<MonitorStatus | null>(null);
  readonly statusError = signal("");
  readonly size = 25;
  readonly offset = signal(0);
  readonly filter = signal("");
  readonly monitorMessages: Record<string, string> = {
    SandboxUnavailable:
      "Hourly sales monitoring requires a production Amazon connection.",
    CostCurrencyMismatch:
      "Some configured costs use a different currency from the Amazon report.",
    ReportProcessingTimeout:
      "Amazon took too long to prepare the report. The monitor will request it again.",
    ReportFailed: "Amazon could not generate this report.",
    ReportCancelled: "Amazon cancelled the report for this hour.",
    OutsideAmazonLookback:
      "The skipped hour is outside Amazon’s reporting window.",
    MissingAmazonPermissions:
      "The Amazon connection needs reporting permission.",
    AuthorizationExpired: "The Amazon connection needs to be authorized again.",
    AmazonRateLimited:
      "Amazon rate-limited the report request. The monitor will try again.",
  };
  readonly alerts = signal<SalesAlert[]>([]);
  readonly more = signal(false);
  readonly loading = signal(false);
  readonly error = signal("");
  asin = "";
  constructor() {
    effect((cleanup) => {
      this.revision();
      this.monitor.set(null);
      this.statusError.set("");
      const sub = this.api.status(this.id()).subscribe({
        next: (value) => this.monitor.set(value),
        error: (e) => this.statusError.set(apiError(e)),
      });
      cleanup(() => sub.unsubscribe());
    });
    effect((cleanup) => {
      this.revision();
      this.loading.set(true);
      this.error.set("");
      this.more.set(false);
      const sub = this.api
        .alerts(this.id(), this.offset(), this.size, this.filter())
        .subscribe({
          next: (page) => {
            this.alerts.set(page.items);
            this.more.set(page.hasMore);
            this.loading.set(false);
          },
          error: (e) => {
            this.loading.set(false);
            this.error.set(apiError(e));
          },
        });
      cleanup(() => sub.unsubscribe());
    });
  }
  reload() {
    this.revision.update((n) => n + 1);
  }
  apply() {
    this.offset.set(0);
    this.filter.set(this.asin.trim().toUpperCase());
  }
}

@Component({
  imports: [CatalogAccountComponent, SalesMonitorComponent],
  template: ` <header class="page-heading">
      <div>
        <h1>Selling price alerts<span class="gold-period">.</span></h1>
        <p class="page-description">
          Find hours when an ASIN’s average Amazon selling price fell below its
          unit cost.
        </p>
      </div>
    </header>
    @if (selected(); as account) {
      <div class="scope-line">
        <span><span class="scope-dot"></span>{{ account.name }}</span
        ><span>Hourly sales · UTC</span>
      </div>
      @for (id of [account.id]; track id) {
        <app-sales-monitor [id]="id" />
      }
    } @else {
      <section class="panel workflow-panel account-scope">
        <app-catalog-account />
      </section>
    }`,
})
export class SalesAlertsComponent {
  readonly selected = inject(VendorAccountsService).selectedCatalog;
}
