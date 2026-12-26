import { Component, inject } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { VendorAccountsService } from "../core/services/vendor-accounts.service";
import { VendorContextService } from "../core/state/vendor-context.service";

@Component({
  selector: "app-catalog-account",
  imports: [FormsModule],
  template: ` <div class="form-field">
      <label for="catalog-scope-account">Vendor account</label>
      <select
        id="catalog-scope-account"
        [ngModel]="context.selected()?.id || ''"
        (ngModelChange)="choose($event)"
      >
        <option value="">Choose an active catalog account</option>
        @for (account of vendors.catalogAccounts(); track account.id) {
          <option [value]="account.id">{{ account.name }}</option>
        }
      </select>
    </div>
    @if (vendors.ready() && !vendors.catalogAccounts().length) {
      <p class="section-note">
        Ask your administrator to grant catalog access to a vendor account.
      </p>
    }`,
})
export class CatalogAccountComponent {
  readonly vendors = inject(VendorAccountsService);
  readonly context = inject(VendorContextService);
  choose(id: string) {
    this.context.choose(
      this.vendors.catalogAccounts().find((account) => account.id === id) ??
        null,
    );
  }
}
