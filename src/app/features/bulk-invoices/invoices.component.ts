import { Component, computed, inject } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { AuthService } from "../../core/auth/auth.service";
import { VendorContextService } from "../../core/state/vendor-context.service";
import { VendorAccountsService } from "../../core/services/vendor-accounts.service";
import { InvoiceWorkspaceComponent } from "./invoice-workspace.component";
import { AccountAccessComponent } from "../team/account-access.component";

@Component({
  imports: [FormsModule, InvoiceWorkspaceComponent, AccountAccessComponent],
  styleUrl: "./invoices.css",
  template: ` <header class="page-heading">
      <div>
        <h1>Bulk invoices<span class="gold-period">.</span></h1>
        <p class="page-description">
          Submit invoices and credit notes, track Amazon validation, and review
          payments and deductions.
        </p>
      </div>
    </header>
    <section class="panel scope-panel">
      <div class="form-field">
        <label for="invoice-account">Vendor account</label>
        <select
          id="invoice-account"
          [ngModel]="selected()?.id || ''"
          (ngModelChange)="choose($event)"
        >
          <option value="">Choose a vendor account</option>
          @for (vendor of vendors.invoiceAccounts(); track vendor.id) {
            <option [value]="vendor.id">
              {{ vendor.name || vendor.vendorCode || vendor.id }}
              @if (vendor.marketplaceName) {
                · {{ vendor.marketplaceName }}
              }
            </option>
          }
        </select>
      </div>
      @if (selected(); as account) {
        @if (account.vendorCode) {
          <p class="muted">{{ account.vendorCode }} · {{ account.region }}</p>
        }
      } @else if (vendors.ready() && !vendors.invoiceAccounts().length) {
        <p class="muted">
          Ask your administrator to grant invoice access to a vendor account.
        </p>
      } @else if (context.selected()?.invoiceAccess === false) {
        <p class="muted">Choose an account with invoice access.</p>
      } @else {
        <p class="muted">
          Choose the account that issued the invoices to start a batch or view
          its history.
        </p>
      }
    </section>
    @for (account of selected() ? [selected()!] : []; track account.id) {
      <app-invoice-workspace [account]="account" />
      @if (isAdmin()) {
        <app-account-access [account]="account" />
      }
    }`,
})
export class InvoicesComponent {
  readonly context = inject(VendorContextService);
  readonly vendors = inject(VendorAccountsService);
  readonly selected = computed(() =>
    this.vendors
      .invoiceAccounts()
      .find((v) => v.id === this.context.selected()?.id),
  );
  private readonly auth = inject(AuthService);
  readonly isAdmin = computed(
    () => this.auth.user()?.role?.toLowerCase() === "admin",
  );
  choose(id: string): void {
    this.context.choose(
      this.vendors.invoiceAccounts().find((account) => account.id === id) ??
        null,
    );
  }
}
