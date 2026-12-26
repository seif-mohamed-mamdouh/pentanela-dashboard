import { DatePipe, DecimalPipe } from "@angular/common";
import { Component, inject, signal } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { RouterLink } from "@angular/router";
import {
  BehaviorSubject,
  EMPTY,
  catchError,
  repeat,
  switchMap,
  takeWhile,
} from "rxjs";
import { VendorAccountsService } from "../../core/services/vendor-accounts.service";
import {
  CatalogImportApiService,
  CatalogImportHistory,
  catalogImportError,
  isFinished,
} from "./catalog-import-api.service";

@Component({
  selector: "app-catalog-import-history",
  imports: [DatePipe, DecimalPipe, RouterLink],
  styleUrl: "./catalog-import.css",
  template: ` <section
    class="panel catalog-results"
    aria-labelledby="history-heading"
  >
    <div class="panel-heading"><h2 id="history-heading">Your imports</h2></div>
    @if (error()) {
      <p class="inline-error catalog-error" role="alert">{{ error() }}</p>
      <button
        class="secondary-button"
        type="button"
        (click)="show(offset.value)"
      >
        Retry history
      </button>
    } @else if (!history()) {
      <p class="catalog-help" role="status">Loading import history.</p>
    }
    @if (history(); as page) {
      @if (page.items.length) {
        <div
          class="table-scroller"
          tabindex="0"
          role="region"
          aria-label="Your workbook imports"
        >
          <table>
            <thead>
              <tr>
                <th scope="col">Workbook</th>
                <th scope="col">Vendor account</th>
                <th scope="col">Submitted</th>
                <th scope="col">Status</th>
                <th scope="col">Rows processed</th>
              </tr>
            </thead>
            <tbody>
              @for (item of page.items; track item.jobId) {
                <tr>
                  <td>
                    <a
                      class="record-link"
                      [routerLink]="['/asin-imports', item.jobId]"
                    >
                      {{
                        item.fileName || "Import " + item.jobId.slice(0, 8)
                      }}</a
                    >
                  </td>
                  <td>{{ accountName(item.accountId) }}</td>
                  <td>{{ item.createdAtUtc | date: "short" }}</td>
                  <td>{{ item.status }}</td>
                  <td>
                    {{ item.total - item.pending | number }} of
                    {{ item.total | number }}
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      } @else {
        <p class="catalog-help">No imports to show.</p>
      }
      @if (offset.value || page.hasMore) {
        <div class="action-row mt-4">
          <button
            class="secondary-button"
            type="button"
            [disabled]="!offset.value"
            (click)="show(offset.value - pageSize)"
          >
            Newer imports
          </button>
          <button
            class="secondary-button"
            type="button"
            [disabled]="!page.hasMore"
            (click)="show(offset.value + pageSize)"
          >
            Older imports
          </button>
        </div>
      }
    }
  </section>`,
})
export class CatalogImportHistoryComponent {
  private readonly api = inject(CatalogImportApiService);
  private readonly vendors = inject(VendorAccountsService);
  readonly pageSize = 20;
  readonly offset = new BehaviorSubject(0);
  readonly history = signal<CatalogImportHistory | null>(null);
  readonly error = signal("");

  constructor() {
    this.offset
      .pipe(
        switchMap((skip) =>
          this.api.history(skip, this.pageSize).pipe(
            repeat({ delay: 5000 }),
            takeWhile(
              (page) => page.items.some((item) => !isFinished(item.status)),
              true,
            ),
            catchError((error) => {
              this.error.set(
                catalogImportError(
                  error,
                  "Your import history could not be loaded.",
                ),
              );
              return EMPTY;
            }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((page) => this.history.set(page));
  }

  show(skip: number): void {
    this.history.set(null);
    this.error.set("");
    this.offset.next(skip);
  }

  accountName(id: string): string {
    const vendor = this.vendors.accounts().find((account) => account.id === id);
    return vendor?.name || vendor?.vendorCode || id;
  }
}
