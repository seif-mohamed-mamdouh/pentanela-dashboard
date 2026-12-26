import { Component, DestroyRef, inject, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { Router } from "@angular/router";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { AuthService } from "../../core/auth/auth.service";
import { apiError } from "../../core/utils/api-error";

@Component({
  imports: [FormsModule],
  template: ` <header class="page-heading">
      <div>
        <h1>My account<span class="gold-period">.</span></h1>
        <p class="page-description">
          {{ auth.user()?.username }} · {{ auth.user()?.email }}
        </p>
      </div>
    </header>
    <section class="panel workflow-panel" style="max-width: 40rem">
      <h2>Change password</h2>
      <p class="section-note">
        Changing your password signs you out of all sessions.
      </p>
      <form #form="ngForm" (ngSubmit)="save()">
        <fieldset [disabled]="busy()">
          <div class="form-grid">
            <label class="form-field full-width"
              >Current password<input
                type="password"
                name="current"
                autocomplete="current-password"
                [(ngModel)]="current"
                required
            /></label>
            <label class="form-field full-width"
              >New password<input
                type="password"
                name="next"
                autocomplete="new-password"
                [(ngModel)]="next"
                maxlength="256"
                required
            /></label>
            <label class="form-field full-width"
              >Confirm new password<input
                type="password"
                name="confirm"
                autocomplete="new-password"
                [(ngModel)]="confirm"
                required
            /></label>
          </div>
          @if (current && next === current) {
            <p class="inline-error">Choose a different new password.</p>
          }
          @if (confirm && confirm !== next) {
            <p class="inline-error">The new passwords must match.</p>
          }
          @if (error()) {
            <p class="inline-error" role="alert">{{ error() }}</p>
          }
          <button
            class="primary-button"
            [disabled]="form.invalid || !valid() || busy()"
          >
            {{ busy() ? "Changing password…" : "Change password" }}
          </button>
        </fieldset>
      </form>
    </section>`,
})
export class MyAccountComponent {
  readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);
  current = "";
  next = "";
  confirm = "";
  readonly busy = signal(false);
  readonly error = signal("");
  valid() {
    return (
      this.current &&
      this.next.trim() &&
      this.next !== this.current &&
      this.next === this.confirm
    );
  }
  save() {
    if (!this.valid() || this.busy()) return;
    this.error.set("");
    this.busy.set(true);
    this.auth
      .changePassword(this.current, this.next)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () => {
          this.current = this.next = this.confirm = "";
          void this.router.navigate(["/login"], {
            queryParams: { passwordChanged: 1 },
            replaceUrl: true,
          });
        },
        error: (e) => {
          this.busy.set(false);
          this.error.set(apiError(e));
        },
      });
  }
}
