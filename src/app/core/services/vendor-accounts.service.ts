import { Injectable, computed, inject, signal } from "@angular/core";
import { HttpClient } from "@angular/common/http";
import { Observable, map, tap } from "rxjs";
import {
  VendorAccountDto,
  VendorAccountRequest,
  ConnectionTestResult,
  WorkspaceAccount,
  UserDto,
} from "../models/api.models";
import { AuthService } from "../auth/auth.service";
import { VendorContextService } from "../state/vendor-context.service";

@Injectable({ providedIn: "root" })
export class VendorAccountsService {
  private readonly http = inject(HttpClient);
  private readonly context = inject(VendorContextService);
  private readonly auth = inject(AuthService);
  private readonly loaded = signal<{
    user: UserDto;
    accounts: WorkspaceAccount[];
  } | null>(null);
  readonly ready = computed(
    () => !!this.loaded() && this.loaded()?.user === this.auth.user(),
  );
  readonly accounts = computed(() => {
    const data = this.loaded();
    return data && data.user === this.auth.user() ? data.accounts : [];
  });
  readonly catalogAccounts = computed(() =>
    this.accounts().filter(
      (v) => v.isActive && (this.auth.isAdmin() || v.catalogAccess === true),
    ),
  );
  readonly selectedCatalog = computed(() =>
    this.catalogAccounts().find((v) => v.id === this.context.selected()?.id),
  );
  readonly invoiceAccounts = computed(() =>
    this.accounts().filter(
      (v) => this.auth.isAdmin() || v.invoiceAccess === true,
    ),
  );

  name(id: string): string {
    return this.accounts().find((v) => v.id === id)?.name || "Vendor account";
  }

  private remember(user: UserDto | null, accounts: WorkspaceAccount[]): void {
    if (!user || this.auth.user() !== user) return;
    this.loaded.set({ user, accounts });
    const selected = this.context.selected();
    if (selected)
      this.context.choose(
        accounts.find((account) => account.id === selected.id) || null,
      );
  }

  workspace(): Observable<WorkspaceAccount[]> {
    if (this.auth.isAdmin()) return this.getAll();
    const user = this.auth.user();
    return this.http
      .get<
        {
          id: string;
          name: string;
          catalogAccess: boolean;
          invoiceAccess: boolean;
        }[]
      >("/api/vendor-accounts/assigned", { cache: "no-store" })
      .pipe(
        map((rows) => rows.map((row) => ({ ...row, isActive: true }))),
        tap((accounts) => this.remember(user, accounts)),
      );
  }
  getAll(): Observable<VendorAccountDto[]> {
    const user = this.auth.user();
    return this.http
      .get<VendorAccountDto[]>("/api/vendor-accounts")
      .pipe(tap((accounts) => this.remember(user, accounts)));
  }
  setAccess(
    accountId: string,
    userId: string,
    grant: boolean,
    scope: "invoice" | "catalog" = "invoice",
  ) {
    const path =
      "/api/vendor-accounts/" +
      encodeURIComponent(accountId) +
      "/" +
      scope +
      "-access/" +
      encodeURIComponent(userId);
    return grant ? this.http.put<void>(path, {}) : this.http.delete<void>(path);
  }
  getById(id: string): Observable<VendorAccountDto> {
    return this.http.get<VendorAccountDto>(
      `/api/vendor-accounts/${encodeURIComponent(id)}`,
    );
  }
  create(request: VendorAccountRequest): Observable<VendorAccountDto> {
    return this.http.post<VendorAccountDto>("/api/vendor-accounts", request);
  }
  update(
    id: string,
    request: VendorAccountRequest & { isActive: boolean },
  ): Observable<VendorAccountDto> {
    return this.http.put<VendorAccountDto>(
      `/api/vendor-accounts/${encodeURIComponent(id)}`,
      request,
    );
  }
  delete(id: string): Observable<void> {
    return this.http.delete<void>(
      `/api/vendor-accounts/${encodeURIComponent(id)}`,
    );
  }
  testConnection(id: string): Observable<ConnectionTestResult> {
    return this.http.post<ConnectionTestResult>(
      `/api/vendor-accounts/${encodeURIComponent(id)}/test-connection`,
      {},
    );
  }
}
