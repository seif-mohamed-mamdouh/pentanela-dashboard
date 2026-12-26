import { HttpClient } from "@angular/common/http";
import { Injectable, inject } from "@angular/core";

export interface InventoryReport {
  reportId: string;
  reportDate?: string;
  processingStatus: string;
  pollAfterSeconds?: number;
}
export interface StockInput {
  asin: string;
  warehouseUnits: number;
}
export interface WarehouseRow extends StockInput {
  amazonSellableUnits?: number;
  warehouseMinusAmazonUnits?: number;
  status: "Match" | "Different" | "MissingAmazonData";
}
export interface MarketReport {
  accountId: string;
  reportId?: string;
  processingStatus?: string;
  amazonLastUpdatedDate?: string;
  error?: { code: string; detail: string; retryAfterSeconds?: number };
}
export interface MarketRow {
  asin: string;
  stockSpreadUnits?: number;
  marketplaces: {
    accountId: string;
    amazonSellableUnits?: number;
    status: "Reported" | "MissingAmazonData" | "ReportUnavailable";
  }[];
}
export interface MarketReports {
  reportDate: string;
  marketplaces: MarketReport[];
  pollAfterSeconds?: number;
}
export interface MarketComparison extends MarketReports {
  items?: MarketRow[];
}

@Injectable({ providedIn: "root" })
export class InventoryApi {
  private readonly http = inject(HttpClient);
  private readonly markets = "/api/amazon/inventory/marketplace-comparisons";
  private reports(id: string) {
    return (
      "/api/vendor-accounts/" + encodeURIComponent(id) + "/inventory/reports"
    );
  }
  request(id: string, date: string) {
    return this.http.post<InventoryReport>(this.reports(id), null, {
      params: date ? { date } : {},
    });
  }
  status(id: string, reportId: string) {
    return this.http.get<InventoryReport>(
      this.reports(id) + "/" + encodeURIComponent(reportId),
      { cache: "no-store" },
    );
  }
  compare(id: string, reportId: string, items: StockInput[]) {
    return this.http.post<{
      report: InventoryReport;
      items?: WarehouseRow[];
      amazonLastUpdatedDate?: string;
    }>(this.reports(id) + "/" + encodeURIComponent(reportId) + "/compare", {
      items,
    });
  }
  requestMarkets(accountIds: string[], date: string) {
    return this.http.post<MarketReports>(this.markets + "/reports", {
      accountIds,
      ...(date ? { date } : {}),
    });
  }
  compareMarkets(
    reportDate: string,
    reports: { accountId: string; reportId: string }[],
    asins: string[],
  ) {
    return this.http.post<MarketComparison>(this.markets, {
      reportDate,
      reports,
      asins,
    });
  }
}

export function reportLabel(status?: string): string {
  switch (status) {
    case "IN_QUEUE":
      return "Queued";
    case "IN_PROGRESS":
      return "Processing";
    case "DONE":
      return "Ready";
    case "FATAL":
      return "Failed";
    case "CANCELLED":
      return "Cancelled";
    default:
      return status || "Unavailable";
  }
}
export function reportDay(daysAgo: number) {
  return new Date(Date.now() - 8 * 3600_000 - daysAgo * 86400_000)
    .toISOString()
    .slice(0, 10);
}
export function stockInput(text: string, warehouse: true): StockInput[];
export function stockInput(text: string, warehouse: false): string[];
export function stockInput(
  text: string,
  warehouse: boolean,
): StockInput[] | string[] {
  const lines = text
    .trim()
    .split(warehouse ? /\r?\n/ : /[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (!lines.length || lines.length > 1000)
    throw new Error("Enter between 1 and 1,000 distinct ASINs.");
  const seen = new Set<string>();
  const items = lines.map((line, i) => {
    const fields = line.split(/[\s,;]+/);
    const asin = fields[0].toUpperCase();
    if (!/^[A-Z0-9]{10}$/.test(asin))
      throw new Error("Row " + (i + 1) + " needs a 10-character ASIN.");
    if (seen.has(asin))
      throw new Error(
        "Row " + (i + 1) + " repeats " + asin + ". Enter each ASIN once.",
      );
    seen.add(asin);
    const units = Number(fields[1]);
    if (
      warehouse &&
      (fields.length !== 2 || !/^\d+$/.test(fields[1]) || units > 2147483647)
    )
      throw new Error(
        "Row " +
          (i + 1) +
          " needs one whole warehouse count between 0 and 2,147,483,647.",
      );
    return { asin, warehouseUnits: units };
  });
  return warehouse ? items : items.map((item) => item.asin);
}
