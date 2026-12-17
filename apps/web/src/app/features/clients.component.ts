import { Component, OnInit, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiService, apiErrorMessage } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import type { Client } from '../core/models';
import { StateViewComponent } from '../shared/state-view.component';

@Component({
  selector: 'app-clients',
  standalone: true,
  imports: [ReactiveFormsModule, StateViewComponent],
  template: `
    <h1>Clientes</h1>

    <div class="toolbar">
      <input
        type="search"
        placeholder="Buscar por nome, documento ou e-mail"
        [value]="search()"
        (input)="onSearch($event)"
        style="max-width: 360px"
      />
      <span class="spacer"></span>
      @if (auth.canWrite()) {
        <button type="button" class="btn" (click)="showForm.set(!showForm())">
          {{ showForm() ? 'Cancelar' : 'Novo cliente' }}
        </button>
      }
    </div>

    @if (showForm()) {
      <form class="card form-grid" [formGroup]="form" (ngSubmit)="create()">
        <div>
          <label for="name">Nome / Razão social</label>
          <input id="name" formControlName="name" />
          @if (form.controls.name.touched && form.controls.name.invalid) {
            <p class="field-error">Informe o nome.</p>
          }
        </div>
        <div>
          <label for="document">CPF ou CNPJ</label>
          <input id="document" formControlName="document" placeholder="Somente números ou formatado" />
          @if (form.controls.document.touched && form.controls.document.invalid) {
            <p class="field-error">Documento inválido.</p>
          }
        </div>
        <div>
          <label for="email">E-mail</label>
          <input id="email" type="email" formControlName="email" />
          @if (form.controls.email.touched && form.controls.email.invalid) {
            <p class="field-error">E-mail inválido.</p>
          }
        </div>
        <div>
          <label for="phone">Telefone</label>
          <input id="phone" formControlName="phone" />
        </div>
        <div>
          <label for="city">Cidade</label>
          <input id="city" formControlName="city" />
        </div>
        <div>
          <label for="state">UF</label>
          <input id="state" formControlName="state" maxlength="2" />
        </div>
        @if (formError()) {
          <p class="field-error" role="alert">{{ formError() }}</p>
        }
        <div>
          <button class="btn" type="submit" [disabled]="form.invalid || saving()">
            {{ saving() ? 'Salvando…' : 'Salvar cliente' }}
          </button>
        </div>
      </form>
    }

    <app-state-view
      [loading]="loading()"
      [error]="error()"
      [empty]="!loading() && !error() && clients().length === 0"
      emptyMessage="Nenhum cliente encontrado."
      (retry)="load()"
    />

    @if (clients().length > 0) {
      <section class="card">
        <table>
          <thead>
            <tr><th>Nome</th><th>Documento</th><th>E-mail</th><th>Cidade/UF</th></tr>
          </thead>
          <tbody>
            @for (client of clients(); track client.id) {
              <tr>
                <td>{{ client.name }}</td>
                <td>{{ client.document }}</td>
                <td>{{ client.email }}</td>
                <td>{{ client.city ?? '—' }}{{ client.state ? '/' + client.state : '' }}</td>
              </tr>
            }
          </tbody>
        </table>
      </section>
    }
  `,
  styles: [
    `
      .form-grid {
        display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
        gap: 1rem; margin-bottom: 1rem;
      }
    `,
  ],
})
export class ClientsComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly fb = inject(FormBuilder);
  readonly auth = inject(AuthService);

  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly clients = signal<Client[]>([]);
  readonly search = signal('');
  readonly showForm = signal(false);
  readonly saving = signal(false);
  readonly formError = signal<string | null>(null);

  readonly form = this.fb.nonNullable.group({
    name: ['', [Validators.required, Validators.minLength(2)]],
    document: ['', [Validators.required, Validators.pattern(/^[\d.\-/]{11,18}$/)]],
    email: ['', [Validators.required, Validators.email]],
    phone: [''],
    city: [''],
    state: ['', [Validators.maxLength(2)]],
  });

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.api.clients(1, this.search()).subscribe({
      next: (page) => {
        this.clients.set(page.items);
        this.loading.set(false);
      },
      error: (err) => {
        this.error.set(apiErrorMessage(err));
        this.loading.set(false);
      },
    });
  }

  onSearch(event: Event): void {
    this.search.set((event.target as HTMLInputElement).value);
    this.load();
  }

  create(): void {
    if (this.form.invalid || this.saving()) return;
    this.saving.set(true);
    this.formError.set(null);
    const raw = this.form.getRawValue();
    this.api
      .createClient({
        name: raw.name,
        document: raw.document,
        email: raw.email,
        phone: raw.phone || undefined,
        city: raw.city || undefined,
        state: raw.state || undefined,
      })
      .subscribe({
        next: () => {
          this.saving.set(false);
          this.showForm.set(false);
          this.form.reset();
          this.load();
        },
        error: (err) => {
          this.formError.set(apiErrorMessage(err));
          this.saving.set(false);
        },
      });
  }
}
