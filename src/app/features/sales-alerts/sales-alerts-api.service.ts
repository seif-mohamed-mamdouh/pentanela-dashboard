import { HttpClient } from "@angular/common/http";
import { Injectable, inject } from "@angular/core";

export interface SalesCost {
  asin: string;
  unitCost: number;
  currency: string;
  enabled: boolean;
  effectiveFromHourUtc: string;
}
export interface SalesAlert {
  asin: string;
  hourStartUtc: string;
  hourEndUtc: string;
  orderedUnits: number;
  orderedRevenue: number;
  averageSalePrice: number;
  unitCost: number;
  currency: string;
  detectedAtUtc: string;
}
export interface MonitorStatus {
  enabled: boolean;
  nextHourUtc?: string;
  lastCheckedHourUtc?: string;
  lastSkippedHourUtc?: string;
  lastReportCurrency?: string;
  lastError?: string;
}

@Injectable({ providedIn: "root" })
export class SalesAlertsApi {
  private readonly http = inject(HttpClient);
  private path(id: string) {
    return "/api/vendor-accounts/" + encodeURIComponent(id) + "/sales-alerts";
  }
  alerts(id: string, skip: number, limit: number, asin: string) {
    return this.http.get<{ items: SalesAlert[]; hasMore: boolean }>(
      this.path(id),
      {
        params: asin ? { skip, limit, asin } : { skip, limit },
        cache: "no-store",
      },
    );
  }
  status(id: string) {
    return this.http.get<MonitorStatus>(this.path(id) + "/status", {
      cache: "no-store",
    });
  }
  costs(id: string, skip: number, limit: number) {
    return this.http.get<SalesCost[]>(this.path(id) + "/costs", {
      params: { skip, limit },
      cache: "no-store",
    });
  }
  setCost(
    id: string,
    asin: string,
    cost: Pick<SalesCost, "currency" | "enabled" | "unitCost">,
  ) {
    return this.http.put<SalesCost>(
      this.path(id) + "/costs/" + encodeURIComponent(asin),
      cost,
    );
  }
}
