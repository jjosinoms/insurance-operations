import { Component, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiService, apiErrorMessage } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import type { ReportRun } from '../core/models';
import { StateViewComponent } from '../shared/state-view.component';
import { formatBrl, formatDate } from '../shared/format';

const STATUS_LABELS: Record<string, string> = {
  QUEUED: 'Na fila',
  RUNNING: 'Processando',
  COMPLETED: 'Concluído',
  PARTIAL: 'Parcial',
  FAILED: 'Falhou',
};

@Component({
  selector: 'app-reports',
  standalone: true,
  imports: [ReactiveFormsModule, StateViewComponent],
  template: `
    <h1>Relatórios em lote</h1>
    <p class="intro">
      Relatórios são gerados pelo worker em segundo plano, com progresso rastreável
      e tolerância a falhas parciais.
    </p>

    @if (auth.canWrite()) {
      <form class="card form-row" [formGroup]="form" (ngSubmit)="create()">
        <div>
          <label for="type">Tipo</label>
          <select id="type" formControlName="type">
            <option value="RENEWALS_NEXT_DAYS">Renovações dos próximos dias</option>
            <option value="PORTFOLIO_SUMMARY">Resumo da carteira ativa</option>
          </select>
        </div>
        <div>
          <label for="days">Janela (dias)</label>
          <input id="days" type="number" min="1" max="365" formControlName="days" />
        </div>
        <button class="btn" type="submit" [disabled]="form.invalid || creating()">
          {{ creating() ? 'Enfileirando…' : 'Gerar relatório' }}
        </button>
      </form>
    }

    @if (actionError()) {
      <p class="field-error" role="alert">{{ actionError() }}</p>
    }

    <app-state-view
      [loading]="loading()"
      [error]="error()"
      [empty]="!loading() && !error() && reports().length === 0"
      emptyMessage="Nenhum relatório gerado ainda."
      (retry)="load()"
    />

    @for (report of reports(); track report.id) {
      <section class="card report">
        <div class="report-head">
          <strong>{{ report.type === 'PORTFOLIO_SUMMARY' ? 'Resumo da carteira' : 'Renovações' }}</strong>
          <span
            class="badge"
            [class.badge-warn]="report.status === 'QUEUED' || report.status === 'RUNNING' || report.status === 'PARTIAL'"
            [class.badge-ok]="report.status === 'COMPLETED'"
            [class.badge-danger]="report.status === 'FAILED'"
          >{{ statusLabels[report.status] }}</span>
          <small>{{ formatDate(report.createdAt) }}</small>
        </div>
        <p>
          Progresso: {{ report.processedItems }}/{{ report.totalItems }} itens
          @if (report.failedItems > 0) {
            · {{ report.failedItems }} com falha
          }
        </p>
        @if (report.totalItems > 0) {
          <progress [value]="report.processedItems + report.failedItems" [max]="report.totalItems"></progress>
        }
        @if (report.lastError) {
          <p class="field-error">{{ report.lastError }}</p>
        }
        @if (report.result?.rows?.length) {
          <table>
            <thead>
              <tr><th>Apólice</th><th>Cliente</th><th>Seguradora</th><th>Prêmio</th><th>Vencimento</th></tr>
            </thead>
            <tbody>
              @for (row of report.result!.rows!; track $index) {
                <tr>
                  <td>{{ row['policyNumber'] }}</td>
                  <td>{{ row['client'] }}</td>
                  <td>{{ row['insurer'] }}</td>
                  <td>{{ formatBrl($any(row['premium'])) }}</td>
                  <td>{{ formatDate($any(row['endDate'])) }}</td>
                </tr>
              }
            </tbody>
          </table>
        }
      </section>
    }
  `,
  styles: [
    `
      .intro { color: #42566e; max-width: 760px; }
      .form-row { display: flex; gap: 1rem; align-items: end; flex-wrap: wrap; margin-bottom: 1rem; }
      .report { margin-bottom: 1rem; }
      .report-head { display: flex; gap: 0.75rem; align-items: center; }
      progress { width: 100%; height: 1rem; }
    `,
  ],
})
export class ReportsComponent implements OnInit, OnDestroy {
  private readonly api = inject(ApiService);
  private readonly fb = inject(FormBuilder);
  readonly auth = inject(AuthService);
  readonly statusLabels = STATUS_LABELS;
  readonly formatBrl = formatBrl;
  readonly formatDate = formatDate;

  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly actionError = signal<string | null>(null);
  readonly reports = signal<ReportRun[]>([]);
  readonly creating = signal(false);
  private pollTimer: ReturnType<typeof setInterval> | null = null;

  readonly form = this.fb.nonNullable.group({
    type: ['RENEWALS_NEXT_DAYS', [Validators.required]],
    days: [30, [Validators.required, Validators.min(1), Validators.max(365)]],
  });

  ngOnInit(): void {
    this.load();
    // Acompanha relatórios em processamento sem recarregar a página.
    this.pollTimer = setInterval(() => {
      if (this.reports().some((r) => r.status === 'QUEUED' || r.status === 'RUNNING')) {
        this.load(true);
      }
    }, 3000);
  }

  ngOnDestroy(): void {
    if (this.pollTimer) clearInterval(this.pollTimer);
  }

  load(silent = false): void {
    if (!silent) this.loading.set(true);
    this.error.set(null);
    this.api.reports().subscribe({
      next: (page) => {
        this.reports.set(page.items);
        this.loading.set(false);
      },
      error: (err) => {
        this.error.set(apiErrorMessage(err));
        this.loading.set(false);
      },
    });
  }

  create(): void {
    if (this.form.invalid || this.creating()) return;
    this.creating.set(true);
    this.actionError.set(null);
    const { type, days } = this.form.getRawValue();
    this.api.createReport(type, Number(days)).subscribe({
      next: () => {
        this.creating.set(false);
        this.load(true);
      },
      error: (err) => {
        this.actionError.set(apiErrorMessage(err));
        this.creating.set(false);
      },
    });
  }
}
