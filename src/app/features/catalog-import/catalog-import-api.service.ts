import {
  HttpClient,
  HttpErrorResponse,
  HttpParams,
} from "@angular/common/http";
import { Injectable, inject } from "@angular/core";
import {
  EMPTY,
  Observable,
  catchError,
  expand,
  last,
  map,
  of,
  startWith,
  switchMap,
  tap,
  timer,
} from "rxjs";
import { apiError } from "../../core/utils/api-error";
import type { CatalogRetailPrice } from "./catalog-price.component";

type CatalogImportStatus = "Queued" | "Running" | "Completed" | "Failed";
type CatalogRowStatus = "Pending" | "Successful" | "Failed" | "Skipped";

export interface CatalogImportJob {
  jobId: string;
  accountId: string;
  marketplaceId?: string;
  isSandbox: boolean;
  status: CatalogImportStatus;
  total: number;
  pending: number;
  successful: number;
  failed: number;
  skipped: number;
  createdAtUtc: string;
  includeLivePrice: boolean;
  error?: string | null;
}

export interface CatalogImportHistory {
  items: (Pick<
    CatalogImportJob,
    "jobId" | "accountId" | "status" | "createdAtUtc" | "total" | "pending"
  > & {
    fileName: string | null;
  })[];
  hasMore: boolean;
}

export interface CatalogImportItem {
  inputNumber: number;
  worksheet: string;
  rowNumber: number;
  asin?: string | null;
  status: CatalogRowStatus;
  errorCode?: string | null;
  error?: string | null;
  product?: CatalogProduct | null;
}

export interface CatalogProduct {
  asin: string;
  title?: string | null;
  brand?: string | null;
  description?: string | null;
  mainImageUrl?: string | null;
  images?: { link?: string | null }[] | null;
  livePrice?: CatalogRetailPrice | null;
}

interface PriceRetry {
  id: string;
  pollAfterSeconds: number;
  statusUrl: string;
}
interface PriceUpdate {
  id: string;
  isComplete: boolean;
  pollAfterSeconds?: number | null;
  items: { asin: string; livePrice: CatalogRetailPrice; isPending: boolean }[];
}
export interface PricePage {
  livePriceRetry?: PriceRetry | null;
  rechecking?: boolean;
  recheckError?: boolean;
}
interface CatalogImportPage extends PricePage {
  jobId: string;
  status: CatalogImportStatus;
  items: CatalogImportItem[];
  nextAfter?: number | null;
}

const catalogPath = "/api/amazon/catalog";
const importPath = `${catalogPath}/bulk-import`;

@Injectable({ providedIn: "root" })
export class CatalogImportApiService {
  private readonly http = inject(HttpClient);

  search(
    accountId: string,
    marketplace: string,
    keyword: string,
    includeLivePrice: boolean,
    pageToken?: string,
  ) {
    let params = new HttpParams()
      .set("accountId", accountId)
      .set("keyword", keyword)
      .set("includeLivePrice", includeLivePrice)
      .set("pageSize", 10);
    if (marketplace) params = params.set("marketplace", marketplace);
    if (pageToken) params = params.set("pageToken", pageToken);
    return this.http.get<
      PricePage & {
        isSandbox: boolean;
        items: CatalogProduct[];
        nextToken?: string;
        previousToken?: string;
      }
    >(`${catalogPath}/search`, { params, cache: "no-store" });
  }

  lookup(
    accountId: string,
    marketplace: string,
    asin: string,
    includeLivePrice: boolean,
  ) {
    return this.http.get<
      PricePage & { isSandbox: boolean; product: CatalogProduct }
    >(`${catalogPath}/${encodeURIComponent(asin)}`, {
      params: marketplace
        ? { accountId, marketplace, includeLivePrice }
        : { accountId, includeLivePrice },
      cache: "no-store",
    });
  }

  imported(
    accountId: string,
    marketplace: string,
    includeLivePrice: boolean,
    afterAsin?: string,
  ) {
    let params = new HttpParams()
      .set("includeLivePrice", includeLivePrice)
      .set("pageSize", 20);
    if (marketplace) params = params.set("marketplace", marketplace);
    if (afterAsin) params = params.set("afterAsin", afterAsin);
    return this.http.get<
      PricePage & {
        isSandbox: boolean;
        items: { product: CatalogProduct }[];
        nextAfterAsin?: string;
      }
    >(`${catalogPath}/accounts/${encodeURIComponent(accountId)}/products`, {
      params,
      cache: "no-store",
    });
  }

  // Emit the first page immediately. Only follow recheck jobs issued for this page by the same API.
  recheck<
    T extends PricePage & { items: (CatalogProduct | CatalogImportItem)[] },
  >(page: T): Observable<T> {
    const link = page.livePriceRetry;
    if (!link) return of(page);
    const path =
      catalogPath + "/live-price-retries/" + encodeURIComponent(link.id);
    if (link.statusUrl !== path) return of({ ...page, recheckError: true });
    const poll = (delay: number | null | undefined) =>
      timer(Math.max(1, delay || 1) * 1000).pipe(
        switchMap(() =>
          this.http.get<PriceUpdate>(path, {
            cache: "no-store",
            timeout: 20_000,
          }),
        ),
        tap((update) => {
          if (update.id !== link.id)
            throw new Error("Unexpected price recheck.");
        }),
      );
    let latest = page;
    return poll(link.pollAfterSeconds).pipe(
      expand((update) =>
        update.isComplete ? EMPTY : poll(update.pollAfterSeconds),
      ),
      map((update) => {
        const prices = new Map(
          update.items.map((item) => [item.asin, item.livePrice]),
        );
        const items = latest.items.map((row) => {
          const product = "inputNumber" in row ? row.product : row;
          const price = product && prices.get(product.asin);
          if (!product || !price || product.livePrice?.status === "Available")
            return row;
          const updated = { ...product, livePrice: price };
          return "inputNumber" in row ? { ...row, product: updated } : updated;
        });
        latest = { ...latest, items, rechecking: !update.isComplete };
        return latest;
      }),
      startWith({ ...page, rechecking: true }),
      catchError(() =>
        of({ ...latest, rechecking: false, recheckError: true }),
      ),
    );
  }

  upload(
    file: File,
    accountId: string,
    marketplace: string,
  ): Observable<CatalogImportJob> {
    const form = new FormData();
    form.append("File", file);
    form.append("AccountId", accountId);
    if (marketplace) form.append("Marketplace", marketplace);
    form.append("IncludeLivePrice", "true");
    return this.http.post<CatalogImportJob>(`${importPath}/excel`, form);
  }

  history(skip: number, pageSize: number) {
    return this.http.get<CatalogImportHistory>(`${importPath}/jobs`, {
      params: { skip, pageSize },
      cache: "no-store",
      timeout: 20_000,
    });
  }

  status(jobId: string): Observable<CatalogImportJob> {
    return this.http.get<CatalogImportJob>(jobPath(jobId), {
      cache: "no-store",
      timeout: 20_000,
    });
  }

  items(
    job: CatalogImportJob,
    after = 0,
    pageSize = 20,
  ): Observable<CatalogImportPage> {
    let params = new HttpParams().set("after", after).set("pageSize", pageSize);
    // Jobs created before background pricing use the existing priced items endpoint.
    if (!job.includeLivePrice) params = params.set("includeLivePrice", true);
    return this.http
      .get<CatalogImportPage>(`${jobPath(job.jobId)}/items`, {
        params,
        cache: "no-store",
        timeout: job.includeLivePrice ? 30_000 : 80_000,
      })
      .pipe(switchMap((page) => this.recheck(page)));
  }

  resultPages(job: CatalogImportJob): Observable<CatalogImportPage> {
    const fetchPage = (after: number) =>
      this.items(job, after, job.includeLivePrice ? 100 : 20).pipe(
        // Collect each row once, after any pending storefront checks.
        last(),
        tap((page) => {
          const next = page.nextAfter;
          if (
            page.jobId !== job.jobId ||
            !isFinished(page.status) ||
            page.items.some((item, i) => item.inputNumber !== after + i + 1) ||
            (next != null &&
              (next <= after ||
                next >= job.total ||
                next !== page.items.at(-1)?.inputNumber))
          ) {
            throw new Error(
              "The import returned an inconsistent results page.",
            );
          }
        }),
      );
    return fetchPage(0).pipe(
      expand(
        (page) => (page.nextAfter == null ? EMPTY : fetchPage(page.nextAfter)),
        1,
      ),
    );
  }
}

function jobPath(jobId: string): string {
  return `${importPath}/jobs/${encodeURIComponent(jobId)}`;
}

export function isFinished(status: CatalogImportStatus): boolean {
  return status === "Completed" || status === "Failed";
}

export function catalogImportError(error: unknown, fallback: string): string {
  if (error instanceof HttpErrorResponse) {
    switch (error.error?.code) {
      case "AccountUnavailable":
        return "Choose an active vendor account in the matching marketplace that you have Catalog access to.";
      case "ImportJobNotFound":
        return "This import is unavailable. Sign in as the original uploader to view your import history.";
    }
    if (error.status === 413)
      return "The server rejected the workbook size. Try a smaller .xlsx file.";
  }
  return apiError(error, fallback);
}
