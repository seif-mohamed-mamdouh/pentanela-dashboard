import { HttpClient, HttpParams } from "@angular/common/http";
import { Injectable, inject } from "@angular/core";

export const listingSections = {
  summaries: "Summaries",
  issues: "Issues",
  productTypes: "Product types",
  attributes: "Attributes",
  offers: "Offers",
  fulfillmentAvailability: "Fulfillment availability",
  procurement: "Procurement",
  relationships: "Relationships",
};
export const requirements = {
  LISTING: "Full listing",
  LISTING_PRODUCT_ONLY: "Product only",
  LISTING_OFFER_ONLY: "Offer only",
};
export type Requirements = keyof typeof requirements;
export interface ListingQuery {
  identifiers?: string;
  identifiersType?: string;
  variationParentSku?: string;
  packageHierarchySku?: string;
  createdAfter?: string;
  createdBefore?: string;
  lastUpdatedAfter?: string;
  lastUpdatedBefore?: string;
  withIssueSeverity?: string;
  withStatus?: string;
  withoutStatus?: string;
  sortBy: "sku" | "createdDate" | "lastUpdatedDate";
  sortOrder: "ASC" | "DESC";
  pageSize: number;
  includedData: string;
  issueLocale?: string;
}
export interface ListingIssue {
  severity: string;
  code: string;
  message: string;
  attributeNames?: string[];
}
export interface Listing {
  sku: string;
  summaries?: {
    asin?: string;
    itemName?: string;
    productType?: string;
    status?: string[];
    createdDate?: string;
    lastUpdatedDate?: string;
    mainImage?: { link: string };
  }[];
  productTypes?: { productType: string }[];
  issues?: ListingIssue[];
  attributes?: Record<string, unknown>;
}
export interface ListingPage {
  items: Listing[];
  numberOfResults?: number;
  pagination?: { nextToken?: string; previousToken?: string };
}
export interface ListingReceipt {
  sku?: string;
  status: string;
  submissionId?: string;
  issues?: ListingIssue[];
}
export interface AttributePatch {
  op: "add" | "replace" | "merge" | "delete";
  path: string;
  value?: unknown;
}
export type ListingBody =
  | {
      productType: string;
      requirements: Requirements;
      attributes: Record<string, unknown>;
    }
  | { productType: string; patches: AttributePatch[] };

export interface ProductType {
  name: string;
  displayName?: string;
}
export interface DefinitionOptions {
  locale: string;
  productTypeVersion: string;
  requirements: Requirements;
  requirementsEnforced: "ENFORCED" | "NOT_ENFORCED";
  parentageLevel: "" | "NONE" | "PARENT" | "CHILD";
}
export interface ProductDefinition {
  productType: string;
  displayName?: string;
  requirements?: Requirements;
  productTypeVersion?: { version?: string };
  schema?: { link?: { resource?: string } };
  propertyGroups?: Record<
    string,
    { title?: string; description?: string; propertyNames?: string[] }
  >;
}

const listings = "/api/amazon/listings";
const itemPath = listings + "/item";
const types = "/api/amazon/product-types";

function params(
  accountId: string,
  options: Record<string, string | number | boolean | undefined>,
) {
  let result = new HttpParams().set("accountId", accountId);
  for (const [key, value] of Object.entries(options)) {
    if (value !== undefined && value !== "") result = result.set(key, value);
  }
  return result;
}

@Injectable({ providedIn: "root" })
export class ListingsApiService {
  private readonly http = inject(HttpClient);

  search(accountId: string, query: ListingQuery, pageToken?: string) {
    return this.http.get<ListingPage>(listings, {
      params: params(accountId, { ...query, pageToken }),
      cache: "no-store",
    });
  }

  item(accountId: string, sku: string, issueLocale: string) {
    return this.http.get<Listing>(itemPath, {
      params: params(accountId, {
        sku,
        issueLocale,
        includedData: Object.keys(listingSections).join(","),
      }),
      cache: "no-store",
    });
  }

  submit(
    accountId: string,
    sku: string,
    issueLocale: string,
    body: ListingBody,
    validationPreview: boolean,
  ) {
    const options = {
      params: params(accountId, { sku, issueLocale, validationPreview }),
    };
    return "patches" in body
      ? this.http.patch<ListingReceipt>(itemPath, body, options)
      : this.http.put<ListingReceipt>(itemPath, body, options);
  }

  remove(accountId: string, sku: string, issueLocale: string) {
    return this.http.delete<ListingReceipt>(itemPath, {
      params: params(accountId, { sku, issueLocale }),
    });
  }

  productTypes(
    accountId: string,
    search: {
      keywords?: string;
      itemName?: string;
      locale: string;
      searchLocale: string;
    },
  ) {
    return this.http.get<{ productTypes: ProductType[] }>(types, {
      params: params(accountId, { ...search }),
      cache: "no-store",
    });
  }

  definition(
    accountId: string,
    productType: string,
    options: DefinitionOptions,
  ) {
    return this.http.get<ProductDefinition>(
      types + "/" + encodeURIComponent(productType),
      {
        params: params(accountId, { ...options }),
        cache: "no-store",
      },
    );
  }
}
