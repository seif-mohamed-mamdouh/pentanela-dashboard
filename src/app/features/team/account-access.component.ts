import {
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  signal,
} from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { FormsModule } from "@angular/forms";
import { UserDto, WorkspaceAccount } from "../../core/models/api.models";
import { OperationsApiService } from "../../core/services/operations-api.service";
import { apiError } from "../../core/utils/api-error";
import { VendorAccountsService } from "../../core/services/vendor-accounts.service";

@Component({
  selector: "app-account-access",
  imports: [FormsModule],
  styles: `
    :host {
      display: block;
      margin-bottom: 16px;
    }
    summary {
      cursor: pointer;
      color: var(--blue);
      font-weight: 600;
    }
    .access-panel > p,
    .access-panel > .form-field,
    .access-panel > .action-row {
      margin-top: 14px;
    }
    .access-panel .form-field {
      max-width: 360px;
    }
  `,
  template: ` <details class="panel access-panel" (toggle)="toggled($event)">
    <summary>Manage {{ scope() }} access</summary>
    <p class="muted">
      Grant or revoke a team member’s permission to
      {{
        scope() === "catalog"
          ? "manage catalog operations, inventory and sales alerts"
          : "submit invoices and view finance records"
      }}
      for {{ account().name || account().vendorCode }}.
    </p>
    @if (listError()) {
      <p class="inline-error" role="alert">{{ listError() }}</p>
      <button class="secondary-button" (click)="load()">
        Reload team members
      </button>
    } @else if (!member() && members() === null) {
      <p class="muted" role="status">Loading team members…</p>
    } @else if (!member() && !members()?.length) {
      <p class="muted">
        There are no staff accounts. Administrators already have
        {{ scope() }} access.
      </p>
    } @else {
      @if (member(); as fixed) {
        <p>
          <strong>{{ fixed.username || fixed.email }}</strong> ·
          {{ account().name }}
        </p>
      } @else {
        <div class="form-field">
          <label [attr.for]="scope() + '-team-member'">Team member</label>
          <select
            [id]="scope() + '-team-member'"
            [disabled]="busy()"
            [ngModel]="userId()"
            (ngModelChange)="select($event)"
          >
            <option value="">Choose a team member</option>
            @for (user of members(); track user.id) {
              <option [value]="user.id">
                {{ user.username || user.email || user.id
                }}{{ user.isActive ? "" : " (inactive)" }}
              </option>
            }
          </select>
        </div>
      }
      @if (confirmRevoke()) {
        <p>
          Revoke {{ scope() }} access for
          <strong>{{
            selected()?.username || selected()?.email || userId()
          }}</strong>
          on this account?
        </p>
        <div class="action-row">
          <button
            class="secondary-button"
            [disabled]="busy()"
            (click)="save(false)"
          >
            Confirm revoke
          </button>
          <button
            class="text-button"
            [disabled]="busy()"
            (click)="confirmRevoke.set(false)"
          >
            Cancel
          </button>
        </div>
      } @else {
        <div class="action-row">
          <button
            class="secondary-button"
            [disabled]="!selected()?.isActive || busy()"
            (click)="save(true)"
          >
            Grant access
          </button>
          <button
            class="text-button"
            [disabled]="!selected() || busy()"
            (click)="confirmRevoke.set(true); message.set('')"
          >
            Revoke access
          </button>
        </div>
      }
      @if (error()) {
        <p class="inline-error" role="alert">{{ error() }}</p>
      }
      @if (message()) {
        <p role="status">{{ message() }}</p>
      }
    }
  </details>`,
})
export class AccountAccessComponent {
  readonly member = input<UserDto>();
  readonly scope = input<"invoice" | "catalog">("invoice");
  readonly account = input.required<WorkspaceAccount>();
  private readonly api = inject(VendorAccountsService);
  private readonly operations = inject(OperationsApiService);
  private readonly destroyRef = inject(DestroyRef);
  readonly members = signal<UserDto[] | null>(null);
  readonly userId = signal("");
  readonly selected = computed(
    () =>
      this.member() ??
      this.members()?.find((user) => user.id === this.userId()),
  );
  readonly confirmRevoke = signal(false);
  readonly busy = signal(false);
  readonly listError = signal("");
  readonly error = signal("");
  readonly message = signal("");
  private loading = false;

  toggled(event: Event): void {
    if (
      !this.member() &&
      (event.target as HTMLDetailsElement).open &&
      this.members() === null
    )
      this.load();
  }
  load(): void {
    if (this.loading) return;
    this.loading = true;
    this.listError.set("");
    this.operations
      .users()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (users) => {
          this.members.set(
            users.filter((user) => user.role?.toLowerCase() !== "admin"),
          );
          this.loading = false;
        },
        error: (error) => {
          this.listError.set(
            apiError(error, "Team members could not be loaded."),
          );
          this.loading = false;
        },
      });
  }
  select(id: string): void {
    this.userId.set(id);
    this.confirmRevoke.set(false);
    this.error.set("");
    this.message.set("");
  }
  save(grant: boolean): void {
    const user = this.selected();
    if (
      !user ||
      this.busy() ||
      (grant ? !user.isActive : !this.confirmRevoke())
    )
      return;
    this.busy.set(true);
    this.error.set("");
    this.message.set("");
    this.api
      .setAccess(this.account().id, user.id, grant, this.scope())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.busy.set(false);
          this.confirmRevoke.set(false);
          this.message.set(
            "Access " +
              (grant ? "granted to " : "revoked for ") +
              (user.username || user.email || user.id) +
              ".",
          );
        },
        error: (error) => {
          this.busy.set(false);
          this.error.set(apiError(error, "Access could not be updated."));
        },
      });
  }
}
