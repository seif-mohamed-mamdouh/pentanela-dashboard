import { Component, inject, signal } from "@angular/core";
import { VendorContextService } from "../../core/state/vendor-context.service";
import { VendorAccountsService } from "../../core/services/vendor-accounts.service";
import { CatalogAccountComponent } from "../../shared/catalog-account.component";
import { WarehouseStockComponent } from "./warehouse-stock.component";
import { MarketplaceStockComponent } from "./marketplace-stock.component";

@Component({
  imports: [
    CatalogAccountComponent,
    WarehouseStockComponent,
    MarketplaceStockComponent,
  ],
  template: ` <header class="page-heading">
      <div>
        <h1>Inventory comparison<span class="gold-period">.</span></h1>
        <p class="page-description">
          Compare Amazon’s daily sellable stock with your warehouse or across
          marketplaces.
        </p>
      </div>
    </header>
    <div class="work-switch" role="group" aria-label="Comparison type">
      <button [attr.aria-pressed]="!multi()" (click)="multi.set(false)">
        Warehouse vs Amazon
      </button>
      <button [attr.aria-pressed]="multi()" (click)="multi.set(true)">
        Across marketplaces
      </button>
    </div>
    @if (multi()) {
      @for (key of [context.selected()?.id || ""]; track key) {
        <app-marketplace-stock />
      }
    } @else {
      @if (selected(); as account) {
        <div class="scope-line">
          <span><span class="scope-dot"></span>{{ account.name }}</span
          ><span>Daily inventory</span>
        </div>
        @for (id of [account.id]; track id) {
          <app-warehouse-stock [id]="id" />
        }
      } @else {
        <section class="panel workflow-panel account-scope">
          <app-catalog-account />
        </section>
      }
    }`,
})
export class InventoryComponent {
  readonly context = inject(VendorContextService);
  readonly selected = inject(VendorAccountsService).selectedCatalog;
  readonly multi = signal(false);
}
