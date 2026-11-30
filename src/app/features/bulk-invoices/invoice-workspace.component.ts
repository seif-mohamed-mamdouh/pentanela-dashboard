import { DatePipe, KeyValuePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { VendorAccountDto } from '../../core/models/api.models';
import { IconComponent } from '../../shared/icon.component';
import { InvoiceApiService, SubmissionSummary, invoiceError, stateLabel } from './invoice-api.service';
import { InvoiceIntakeComponent } from './invoice-intake.component';

@Component({
  selector: 'app-invoice-workspace',
  imports: [DatePipe, KeyValuePipe, RouterLink, IconComponent, InvoiceIntakeComponent],
  styleUrl: './invoices.css',
  template: `
    @if (!denied()) {
      @if (!account().isActive) {
        <p class="panel workflow-panel">This account is inactive. You can still review its submission history.</p>
      } @else if (account().marketplaceId === 'A21TJRUUN4KGV') {
        <p class="panel workflow-panel">Amazon does not support Direct Fulfillment invoice submissions for India.</p>
      } @else {
        <app-invoice-intake [account]="account()" (queued)="load(0)" />
      }
    }
    <section class="panel workflow-panel">
      <div class="panel-heading"><h2>Submission history</h2>
        <button class="secondary-button" type="button" [disabled]="loading()" (click)="load(offset())">
          <app-icon name="refresh" [size]="15" />Refresh history</button></div>
      @if (loading()) { <p class="muted" role="status">Loading submissions…</p> }
      @else if (error()) { <p class="inline-error" role="alert">{{ error() }}</p> }
      @else if (page().length) {
        <div class="table-scroller" tabindex="0" role="region" aria-label="Submission history">
          <table><thead><tr><th scope="col">Submitted</th><th scope="col">Environment</th>
            <th scope="col">Invoices</th><th scope="col">Amazon requests</th></tr></thead>
            <tbody>@for (row of page(); track row.submissionId) {
              <tr><td><a class="record-link" [routerLink]="['/bulk-invoices', row.submissionId]">{{ row.createdAtUtc | date:'medium' }}</a>
                  <small class="ref">{{ row.submissionId.slice(0, 8) }}</small></td>
                <td>{{ row.isSandbox ? 'Sandbox' : 'Production' }}</td><td>{{ row.invoiceCount }}</td>
                <td><div class="state-list">@for (entry of row.requestsByStatus | keyvalue; track entry.key) {
                  <span>{{ entry.value }} {{ label(entry.key) }}</span>
                }</div></td></tr>
            }</tbody></table>
        </div>
      } @else { <p class="muted">{{ offset() ? 'No older submissions.' : 'No invoice submissions for this account yet.' }}</p> }
      @if (offset() || hasMore()) {
        <div class="table-footer"><span>Page {{ offset() / pageSize + 1 }}</span><div class="action-row">
          <button class="pagination-button" [disabled]="loading() || !offset()" (click)="load(offset() - pageSize)">Newer</button>
          <button class="pagination-button" [disabled]="loading() || !hasMore()" (click)="load(offset() + pageSize)">Older</button>
        </div></div>
      }
    </section>`,
})
export class InvoiceWorkspaceComponent implements OnInit {
  readonly account = input.required<VendorAccountDto>();
  private readonly api = inject(InvoiceApiService);
  private readonly destroyRef = inject(DestroyRef);
  private historyRequest?: Subscription;
  readonly pageSize = 15;
  readonly offset = signal(0);
  readonly page = signal<SubmissionSummary[]>([]);
  readonly hasMore = signal(false);
  readonly denied = signal(false);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly label = stateLabel;

  ngOnInit(): void { this.load(0); }

  load(skip: number): void {
    this.historyRequest?.unsubscribe();
    this.loading.set(true);
    this.error.set('');
    this.offset.set(skip);
    this.hasMore.set(false);
    this.historyRequest = this.api.history(this.account().id, skip, this.pageSize + 1)
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: rows => {
          this.page.set(rows.slice(0, this.pageSize));
          this.hasMore.set(rows.length > this.pageSize);
          this.denied.set(false);
          this.loading.set(false);
        },
        error: error => {
          this.denied.set(error instanceof HttpErrorResponse && [403, 404].includes(error.status));
          this.page.set([]);
          this.error.set(invoiceError(error, 'Submission history could not be loaded.'));
          this.loading.set(false);
        },
      });
  }
}
