import {
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  input,
  output,
  signal,
} from "@angular/core";
import { DatePipe } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { UserDto } from "../../core/models/api.models";
import { OperationsApiService } from "../../core/services/operations-api.service";
import { VendorAccountsService } from "../../core/services/vendor-accounts.service";
import { VendorContextService } from "../../core/state/vendor-context.service";
import { apiError } from "../../core/utils/api-error";
import { AccountAccessComponent } from "./account-access.component";

@Component({
  selector: "app-team-member-detail",
  imports: [DatePipe, FormsModule, AccountAccessComponent],
  template: ` <section class="panel workflow-panel">
      <div class="panel-heading">
        <h2>Team member details</h2>
        <button class="secondary-button" (click)="closed.emit()">Close</button>
      </div>
      @if (member(); as user) {
        <h3>{{ user.username }}</h3>
        <dl class="operating-facts">
          <div>
            <dt>Email</dt>
            <dd>{{ user.email }}</dd>
          </div>
          <div>
            <dt>Role</dt>
            <dd>{{ user.role }}</dd>
          </div>
          <div>
            <dt>Status</dt>
            <dd>{{ user.isActive ? "Active" : "Inactive" }}</dd>
          </div>
          <div>
            <dt>Last sign-in</dt>
            <dd>
              {{ (user.lastLoginAtUtc | date: "medium") || "No sign-ins yet" }}
            </dd>
          </div>
        </dl>
        @if (user.role?.toLowerCase() !== "admin") {
          <label class="form-field workflow-choice"
            >Manage permissions for account<select
              [ngModel]="accountId()"
              (ngModelChange)="accountId.set($event)"
            >
              <option value="">Choose a vendor account</option>
              @for (vendor of vendors.catalogAccounts(); track vendor.id) {
                <option [value]="vendor.id">{{ vendor.name }}</option>
              }
            </select></label
          >
        }
      } @else if (error()) {
        <p class="inline-error" role="alert">
          {{ error() }}
          <button class="text-button" (click)="load()">Retry</button>
        </p>
      } @else {
        <p class="section-note" role="status">Loading team member…</p>
      }
    </section>
    @if (member(); as user) {
      @if (user.role?.toLowerCase() !== "admin" && account(); as vendor) {
        @for (item of [vendor]; track item.id) {
          <app-account-access
            [account]="item"
            [member]="user"
            scope="catalog"
          />
          <app-account-access
            [account]="item"
            [member]="user"
            scope="invoice"
          />
        }
      }
    }`,
})
export class TeamMemberDetailComponent implements OnInit {
  readonly id = input.required<string>();
  readonly closed = output<void>();
  readonly vendors = inject(VendorAccountsService);
  private readonly api = inject(OperationsApiService);
  private readonly destroy = inject(DestroyRef);
  readonly accountId = signal(
    inject(VendorContextService).selected()?.id || "",
  );
  readonly account = computed(() =>
    this.vendors.catalogAccounts().find((v) => v.id === this.accountId()),
  );
  readonly member = signal<UserDto | null>(null);
  readonly error = signal("");
  ngOnInit() {
    this.load();
  }
  load() {
    this.error.set("");
    this.api
      .user(this.id())
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (user) => this.member.set(user),
        error: (e) => this.error.set(apiError(e)),
      });
  }
}
