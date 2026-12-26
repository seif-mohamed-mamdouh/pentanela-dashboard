import { Component, inject, input, OnInit, signal } from "@angular/core";
import { Router, RouterLink } from "@angular/router";
import { AuthService } from "../../core/auth/auth.service";
import { VendorAccountsService } from "../../core/services/vendor-accounts.service";
import { CatalogAccountComponent } from "../../shared/catalog-account.component";
import { IconComponent } from "../../shared/icon.component";
import {
  ListingEditorComponent,
  ListingTarget,
} from "./listing-editor.component";
import { ListingSearchComponent } from "./listing-search.component";
import { ProductTypesComponent } from "./product-types.component";
import { WorkspaceAccount } from "../../core/models/api.models";

@Component({
  selector: "app-listing-workspace",
  imports: [
    ListingEditorComponent,
    ListingSearchComponent,
    ProductTypesComponent,
  ],
  styleUrl: "./listings.css",
  template: `
    @if (target(); as listing) {
      <app-listing-editor
        [account]="account()"
        [target]="listing"
        (closed)="target.set(null); $event && search.reset()"
      />
    }
    <section class="panel directory-panel" [hidden]="!!target()">
      <div class="filter-tabs">
        <button
          type="button"
          [class.is-active]="!types()"
          [attr.aria-pressed]="!types()"
          (click)="types.set(false)"
        >
          Listings
        </button>
        <button
          type="button"
          [class.is-active]="types()"
          [attr.aria-pressed]="types()"
          (click)="types.set(true)"
        >
          Product types
        </button>
      </div>
      <div class="listing-body">
        <div class="panel-heading">
          <h2>{{ types() ? "Product type definitions" : "Find a listing" }}</h2>
          <button class="primary-button" type="button" (click)="open({})">
            New listing
          </button>
        </div>
        <app-listing-search
          #search
          [hidden]="types()"
          [accountId]="account().id"
          (opened)="open($event)"
        />
        @if (types()) {
          <app-product-types
            [accountId]="account().id"
            (chosen)="open({ type: $event })"
          />
        }
      </div>
    </section>
  `,
})
class ListingWorkspaceComponent implements OnInit {
  readonly account = input.required<WorkspaceAccount>();
  readonly initialSku = input<string>();
  readonly target = signal<ListingTarget | null>(null);
  readonly types = signal(false);
  ngOnInit() {
    if (this.initialSku()) this.open({ sku: this.initialSku() });
  }
  open(target: ListingTarget) {
    this.target.set(target);
    window.scrollTo({ top: 0, behavior: "instant" });
  }
}

@Component({
  imports: [
    RouterLink,
    CatalogAccountComponent,
    IconComponent,
    ListingWorkspaceComponent,
  ],
  styleUrl: "./listings.css",
  template: `
    <header class="page-heading">
      <div>
        <p class="eyebrow">VENDOR CATALOG</p>
        <h1>Amazon listings<span class="gold-period">.</span></h1>
        <p class="page-description">
          Review SKUs, check product requirements and submit changes to Amazon.
        </p>
      </div>
      <a class="secondary-button" routerLink="/bulk-upload"
        ><app-icon name="upload" [size]="16" />Bulk uploads</a
      >
    </header>
    @if (isAdmin() && account(); as vendor) {
      <div class="scope-line">
        <span
          ><span class="scope-dot"></span
          >{{ vendor.name || vendor.vendorCode }} ·
          {{ vendor.marketplaceName || vendor.marketplaceId }}</span
        >
        <span>Administrator</span>
      </div>
      @for (scope of [vendor]; track scope.id) {
        <app-listing-workspace
          [account]="scope"
          [initialSku]="
            initial?.accountId === scope.id ? initial.sku : undefined
          "
        />
      }
    } @else if (isAdmin()) {
      <section class="panel account-scope">
        <h2>Choose a vendor account</h2>
        <p class="listing-note mb-5 mt-2">
          Listings and product types use the active account’s Amazon
          marketplace.
        </p>
        <app-catalog-account />
      </section>
    }
  `,
})
export class ListingsComponent {
  readonly account = inject(VendorAccountsService).selectedCatalog;
  readonly isAdmin = inject(AuthService).isAdmin;
  readonly initial = inject(Router).currentNavigation()?.extras.info as
    { accountId: string; sku: string } | undefined;
}
