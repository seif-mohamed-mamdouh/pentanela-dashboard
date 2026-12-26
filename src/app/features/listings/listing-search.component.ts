import { DatePipe, JsonPipe, KeyValuePipe } from "@angular/common";
import {
  Component,
  DestroyRef,
  inject,
  input,
  output,
  signal,
} from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { FormsModule } from "@angular/forms";
import { apiError } from "../../core/utils/api-error";
import { IconComponent } from "../../shared/icon.component";
import { ListingIssuesComponent } from "./listing-issues.component";
import {
  ListingPage,
  ListingQuery,
  ListingsApiService,
  listingSections,
} from "./listings-api.service";

function defaultFilters() {
  return {
    mode: "SKU",
    text: "",
    severity: "",
    status: "",
    locale: "",
    pageSize: 10,
    sortBy: "lastUpdatedDate" as ListingQuery["sortBy"],
    sortOrder: "DESC" as ListingQuery["sortOrder"],
    createdAfter: "",
    createdBefore: "",
    lastUpdatedAfter: "",
    lastUpdatedBefore: "",
    sections: {
      summaries: true,
      issues: true,
      productTypes: true,
      attributes: false,
      offers: false,
      procurement: false,
      relationships: false,
      fulfillmentAvailability: false,
    },
  };
}

@Component({
  selector: "app-listing-search",
  imports: [
    FormsModule,
    DatePipe,
    KeyValuePipe,
    JsonPipe,
    IconComponent,
    ListingIssuesComponent,
  ],
  templateUrl: "./listing-search.component.html",
  styleUrl: "./listings.css",
})
export class ListingSearchComponent {
  readonly accountId = input.required<string>();
  readonly opened = output<{ sku: string; locale: string }>();
  private readonly api = inject(ListingsApiService);
  private readonly destroy = inject(DestroyRef);
  readonly sections = listingSections;
  readonly identifiers = [
    "SKU",
    "ASIN",
    "EAN",
    "FNSKU",
    "GTIN",
    "ISBN",
    "JAN",
    "MINSAN",
    "UPC",
  ];
  readonly page = signal<ListingPage | null>(null);
  readonly loading = signal(false);
  readonly error = signal("");
  filters = defaultFilters();
  private applied?: ListingQuery;
  private tokens: (string | undefined)[] = [];
  index = 0;

  reset() {
    this.filters = defaultFilters();
    this.page.set(null);
    this.error.set("");
    this.applied = undefined;
  }

  open(sku: string, locale = this.filters.locale.trim()) {
    if (sku.trim() && sku.length <= 100 && !this.loading())
      this.opened.emit({ sku, locale });
  }

  search() {
    if (this.loading()) return;
    const f = this.filters;
    this.error.set("");
    this.page.set(null);
    const data = Object.entries(f.sections)
      .filter(([, active]) => active)
      .map(([key]) => key);
    const text = f.text.trim();
    const byId = this.identifiers.includes(f.mode);
    const ids = text.split(",").map((part) => part.trim());
    if (byId && text && (ids.length > 20 || ids.some((id) => !id))) {
      this.error.set(
        "Enter up to 20 identifiers separated by commas, without empty entries.",
      );
      return;
    }
    if (!byId && (!text || f.text.length > 100)) {
      this.error.set("Enter a SKU of up to 100 characters.");
      return;
    }
    if (!data.length) {
      this.error.set("Choose at least one section to include in results.");
      return;
    }
    if (
      (f.createdAfter && f.createdBefore && f.createdAfter > f.createdBefore) ||
      (f.lastUpdatedAfter &&
        f.lastUpdatedBefore &&
        f.lastUpdatedAfter > f.lastUpdatedBefore)
    ) {
      this.error.set("The start of each date range must precede its end.");
      return;
    }
    if (!Number.isInteger(f.pageSize) || f.pageSize < 1 || f.pageSize > 20) {
      this.error.set("Choose between 1 and 20 results per page.");
      return;
    }
    const iso = (value: string) =>
      value ? new Date(value).toISOString() : undefined;
    this.applied = {
      identifiers: byId && text ? ids.join(",") : undefined,
      identifiersType: byId && text ? f.mode : undefined,
      variationParentSku: f.mode === "parent" ? f.text : undefined,
      packageHierarchySku: f.mode === "package" ? f.text : undefined,
      createdAfter: iso(f.createdAfter),
      createdBefore: iso(f.createdBefore),
      lastUpdatedAfter: iso(f.lastUpdatedAfter),
      lastUpdatedBefore: iso(f.lastUpdatedBefore),
      withIssueSeverity: f.severity,
      withStatus: f.status === "with" ? "DISCOVERABLE" : undefined,
      withoutStatus: f.status === "without" ? "DISCOVERABLE" : undefined,
      sortBy: f.sortBy,
      sortOrder: f.sortOrder,
      pageSize: f.pageSize,
      includedData: data.join(","),
      issueLocale: f.locale.trim(),
    };
    this.tokens = [];
    this.index = 0;
    this.load(0);
  }

  load(index: number) {
    if (!this.applied || this.loading() || index < 0) return;
    this.loading.set(true);
    this.error.set("");
    this.api
      .search(this.accountId(), this.applied, this.tokens[index])
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (result) => {
          this.page.set(result);
          this.index = index;
          this.tokens[index + 1] = result.pagination?.nextToken;
          this.loading.set(false);
        },
        error: (e) => {
          this.error.set(
            apiError(e, "Amazon listings could not be loaded. Try again."),
          );
          this.loading.set(false);
        },
      });
  }
}
