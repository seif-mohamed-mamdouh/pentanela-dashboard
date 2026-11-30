import { Component, DestroyRef, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { UserDto, VendorAccountDto } from '../../core/models/api.models';
import { OperationsApiService } from '../../core/services/operations-api.service';
import { apiError } from '../../core/utils/api-error';
import { InvoiceApiService } from './invoice-api.service';

@Component({
  selector: 'app-invoice-access',
  imports: [FormsModule],
  styleUrl: './invoices.css',
  template: `
    <details class="panel access-panel" (toggle)="toggled($event)"><summary>Manage invoice access</summary>
      <p class="muted">Grant or revoke a team member’s permission to submit invoices and view history for {{ account().name || account().vendorCode }}.</p>
      @if (listError()) {
        <p class="inline-error" role="alert">{{ listError() }}</p>
        <button class="secondary-button" (click)="load()">Reload team members</button>
      } @else if (members() === null) { <p class="muted" role="status">Loading team members…</p> }
      @else if (!members()?.length) { <p class="muted">There are no staff accounts. Administrators already have invoice access.</p> }
      @else {
        <div class="form-field"><label for="invoice-team-member">Team member</label>
          <select id="invoice-team-member" [disabled]="busy()" [ngModel]="userId()" (ngModelChange)="select($event)">
          <option value="">Choose a team member</option>
          @for (user of members(); track user.id) {
            <option [value]="user.id">{{ user.username || user.email || user.id }}{{ user.isActive ? '' : ' (inactive)' }}</option>
          }
        </select></div>
        @if (confirmRevoke()) {
          <p>Revoke invoice access for <strong>{{ selected()?.username || selected()?.email || userId() }}</strong> on this account?</p>
          <div class="action-row"><button class="secondary-button" [disabled]="busy()" (click)="save(false)">Confirm revoke</button>
            <button class="text-button" [disabled]="busy()" (click)="confirmRevoke.set(false)">Cancel</button></div>
        } @else {
          <div class="action-row"><button class="secondary-button" [disabled]="!selected()?.isActive || busy()" (click)="save(true)">Grant access</button>
            <button class="text-button" [disabled]="!selected() || busy()" (click)="confirmRevoke.set(true); message.set('')">Revoke access</button></div>
        }
        @if (error()) { <p class="inline-error" role="alert">{{ error() }}</p> }
        @if (message()) { <p role="status">{{ message() }}</p> }
      }
    </details>`,
})
export class InvoiceAccessComponent {
  readonly account = input.required<VendorAccountDto>();
  private readonly api = inject(InvoiceApiService);
  private readonly operations = inject(OperationsApiService);
  private readonly destroyRef = inject(DestroyRef);
  readonly members = signal<UserDto[] | null>(null);
  readonly userId = signal('');
  readonly selected = computed(() => this.members()?.find(user => user.id === this.userId()));
  readonly confirmRevoke = signal(false);
  readonly busy = signal(false);
  readonly listError = signal('');
  readonly error = signal('');
  readonly message = signal('');
  private loading = false;

  toggled(event: Event): void {
    if ((event.target as HTMLDetailsElement).open && this.members() === null) this.load();
  }
  load(): void {
    if (this.loading) return;
    this.loading = true;
    this.listError.set('');
    this.operations.users().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: users => { this.members.set(users.filter(user => user.role?.toLowerCase() !== 'admin')); this.loading = false; },
      error: error => { this.listError.set(apiError(error, 'Team members could not be loaded.')); this.loading = false; },
    });
  }
  select(id: string): void {
    this.userId.set(id);
    this.confirmRevoke.set(false);
    this.error.set('');
    this.message.set('');
  }
  save(grant: boolean): void {
    const user = this.selected();
    if (!user || this.busy() || (grant ? !user.isActive : !this.confirmRevoke())) return;
    this.busy.set(true);
    this.error.set('');
    this.message.set('');
    this.api.setAccess(this.account().id, user.id, grant).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.busy.set(false);
        this.confirmRevoke.set(false);
        this.message.set('Access ' + (grant ? 'granted to ' : 'revoked for ') + (user.username || user.email || user.id) + '.');
      },
      error: error => { this.busy.set(false); this.error.set(apiError(error, 'Access could not be updated.')); },
    });
  }
}
