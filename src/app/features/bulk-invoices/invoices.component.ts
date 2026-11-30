import { Component, computed, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../core/auth/auth.service';
import { VendorContextService } from '../../core/state/vendor-context.service';
import { VendorAccountsService } from '../../core/services/vendor-accounts.service';
import { InvoiceWorkspaceComponent } from './invoice-workspace.component';
import { InvoiceAccessComponent } from './invoice-access.component';

@Component({
  imports: [FormsModule, InvoiceWorkspaceComponent, InvoiceAccessComponent],
  styleUrl: './invoices.css',
  template: `
    <header class="page-heading"><div>
      <h1>Bulk invoices<span class="gold-period">.</span></h1>
      <p class="page-description">Submit Direct Fulfillment invoices to Amazon and track their validation.</p>
    </div></header>
    <section class="panel scope-panel">
      <div class="form-field"><label for="invoice-account">Vendor account</label>
        <select id="invoice-account" [ngModel]="context.selected()?.id || ''" (ngModelChange)="choose($event)">
          <option value="">Choose a vendor account</option>
          @for (vendor of vendors.accounts(); track vendor.id) {
            <option [value]="vendor.id">{{ vendor.name || vendor.vendorCode || vendor.id }} · {{ vendor.marketplaceName || vendor.marketplaceId }}</option>
          }
        </select>
      </div>
      @if (context.selected(); as account) {
        <p class="muted">{{ account.vendorCode }} · {{ account.region }}</p>
      } @else { <p class="muted">Choose the account that issued the invoices to start a batch or view its history.</p> }
    </section>
    @for (account of context.selected() ? [context.selected()!] : []; track account.id) {
      <app-invoice-workspace [account]="account" />
      @if (isAdmin()) { <app-invoice-access [account]="account" /> }
    }`,
})
export class InvoicesComponent {
  readonly context = inject(VendorContextService);
  readonly vendors = inject(VendorAccountsService);
  private readonly auth = inject(AuthService);
  readonly isAdmin = computed(() => this.auth.user()?.role?.toLowerCase() === 'admin');
  choose(id: string): void {
    this.context.choose(this.vendors.accounts().find(account => account.id === id) ?? null);
  }
}
