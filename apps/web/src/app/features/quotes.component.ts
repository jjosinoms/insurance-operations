import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService, apiErrorMessage } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import { PRODUCT_LABELS, type Quote } from '../core/models';
import { StateViewComponent } from '../shared/state-view.component';
import { formatBrl, formatDate } from '../shared/format';

const STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Rascunho',
  SENT: 'Enviada',
  APPROVED: 'Aprovada',
  REJECTED: 'Recusada',
  EXPIRED: 'Expirada',
  CONVERTED: 'Convertida',
};

@Component({
  selector: 'app-quotes',
  standalone: true,
  imports: [RouterLink, StateViewComponent],
  template: `
    <h1>Cotações</h1>
    <div class="toolbar">
      <select [value]="statusFilter()" (change)="onFilter($event)" style="max-width: 220px">
        <option value="">Todos os status</option>
        <option value="DRAFT">Rascunho</option>
        <option value="SENT">Enviada</option>
        <option value="APPROVED">Aprovada</option>
        <option value="REJECTED">Recusada</option>
        <option value="CONVERTED">Convertida</option>
      </select>
      <span class="spacer"></span>
      @if (auth.canWrite()) {
        <a class="btn" routerLink="/cotacoes/nova">Nova cotação</a>
      }
    </div>

    @if (actionError()) {
      <p class="field-error" role="alert">{{ actionError() }}</p>
    }
    @if (notice()) {
      <p class="notice" role="status">{{ notice() }}</p>
    }

    <app-state-view
      [loading]="loading()"
      [error]="error()"
      [empty]="!loading() && !error() && quotes().length === 0"
      emptyMessage="Nenhuma cotação neste filtro."
      (retry)="load()"
    />

    @if (quotes().length > 0) {
      <section class="card">
        <table>
          <thead>
            <tr>
              <th>Cliente</th><th>Produto</th><th>Cobertura</th><th>Prêmio</th>
              <th>Validade</th><th>Status</th><th>Ações</th>
            </tr>
          </thead>
          <tbody>
            @for (quote of quotes(); track quote.id) {
              <tr>
                <td>{{ quote.client?.name ?? '—' }}</td>
                <td>{{ productLabels[quote.productType] }}</td>
                <td>{{ formatBrl(quote.coverageAmount) }}</td>
                <td>{{ formatBrl(quote.premium) }}</td>
                <td>{{ formatDate(quote.validUntil) }}</td>
                <td><span class="badge">{{ statusLabels[quote.status] }}</span></td>
                <td class="actions">
                  @if (auth.canWrite()) {
                    @if (quote.status === 'DRAFT') {
                      <button type="button" class="btn btn-secondary btn-small" (click)="changeStatus(quote, 'SENT')">Enviar</button>
                    }
                    @if (quote.status === 'SENT') {
                      <button type="button" class="btn btn-secondary btn-small" (click)="changeStatus(quote, 'APPROVED')">Aprovar</button>
                      <button type="button" class="btn btn-secondary btn-small" (click)="changeStatus(quote, 'REJECTED')">Recusar</button>
                    }
                    @if (quote.status === 'APPROVED') {
                      <button type="button" class="btn btn-small" (click)="convert(quote)">Converter em apólice</button>
                    }
                  }
                </td>
              </tr>
            }
          </tbody>
        </table>
      </section>
    }
  `,
  styles: [
    `
      .actions { display: flex; gap: 0.4rem; flex-wrap: wrap; }
      .notice { color: #14632f; font-weight: 600; }
    `,
  ],
})
export class QuotesComponent implements OnInit {
  private readonly api = inject(ApiService);
  readonly auth = inject(AuthService);
  readonly productLabels = PRODUCT_LABELS;
  readonly statusLabels = STATUS_LABELS;
  readonly formatBrl = formatBrl;
  readonly formatDate = formatDate;

  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly actionError = signal<string | null>(null);
  readonly notice = signal<string | null>(null);
  readonly quotes = signal<Quote[]>([]);
  readonly statusFilter = signal('');

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.api.quotes(this.statusFilter()).subscribe({
      next: (page) => {
        this.quotes.set(page.items);
        this.loading.set(false);
      },
      error: (err) => {
        this.error.set(apiErrorMessage(err));
        this.loading.set(false);
      },
    });
  }

  onFilter(event: Event): void {
    this.statusFilter.set((event.target as HTMLSelectElement).value);
    this.load();
  }

  changeStatus(quote: Quote, status: string): void {
    this.actionError.set(null);
    this.api.updateQuoteStatus(quote.id, status, quote.version).subscribe({
      next: () => this.load(),
      error: (err) => this.actionError.set(apiErrorMessage(err)),
    });
  }

  convert(quote: Quote): void {
    const policyNumber = window.prompt('Número da apólice emitida pela seguradora:');
    if (!policyNumber) return;
    const insurer = window.prompt('Seguradora:', 'Seguradora Horizonte');
    if (!insurer) return;
    const start = new Date();
    const end = new Date(Date.now() + 365 * 86400000);
    this.actionError.set(null);
    this.api
      .convertQuote(quote.id, {
        policyNumber,
        insurer,
        startDate: start.toISOString(),
        endDate: end.toISOString(),
      })
      .subscribe({
        next: (policy) => {
          this.notice.set(`Apólice ${policy.policyNumber} criada a partir da cotação.`);
          this.load();
        },
        error: (err) => this.actionError.set(apiErrorMessage(err)),
      });
  }
}
