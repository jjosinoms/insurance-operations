import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../core/auth.service';
import { apiErrorMessage } from '../core/api.service';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [ReactiveFormsModule],
  template: `
    <main class="login-wrap">
      <form class="card login-card" [formGroup]="form" (ngSubmit)="submit()">
        <h1>Insurance Operations</h1>
        <p class="subtitle">Painel operacional da corretora — projeto de portfólio.</p>

        <label for="email">E-mail</label>
        <input id="email" type="email" formControlName="email" autocomplete="email" />
        @if (form.controls.email.touched && form.controls.email.invalid) {
          <p class="field-error">Informe um e-mail válido.</p>
        }

        <label for="password">Senha</label>
        <input id="password" type="password" formControlName="password" autocomplete="current-password" />
        @if (form.controls.password.touched && form.controls.password.invalid) {
          <p class="field-error">Informe a senha.</p>
        }

        @if (error()) {
          <p class="field-error" role="alert">{{ error() }}</p>
        }

        <button class="btn" type="submit" [disabled]="form.invalid || loading()">
          {{ loading() ? 'Entrando…' : 'Entrar' }}
        </button>
        <p class="hint">
          Demo local (seed): admin&#64;demo.local / demo-admin-123 ou
          corretor&#64;demo.local / demo-broker-123
        </p>
      </form>
    </main>
  `,
  styles: [
    `
      .login-wrap { min-height: 100vh; display: grid; place-items: center; padding: 1rem; }
      .login-card { width: min(420px, 100%); display: grid; gap: 0.6rem; }
      .subtitle { color: #5b6b7f; margin: 0 0 0.5rem; }
      .hint { color: #5b6b7f; font-size: 0.82rem; margin: 0.5rem 0 0; }
    `,
  ],
})
export class LoginComponent {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly form = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required]],
  });

  submit(): void {
    if (this.form.invalid || this.loading()) return;
    this.loading.set(true);
    this.error.set(null);
    const { email, password } = this.form.getRawValue();
    this.auth.login(email, password).subscribe({
      next: () => void this.router.navigate(['/dashboard']),
      error: (err) => {
        this.error.set(apiErrorMessage(err));
        this.loading.set(false);
      },
    });
  }
}
