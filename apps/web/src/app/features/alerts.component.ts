import { Component, OnInit, inject, signal } from '@angular/core';
import { ApiService, apiErrorMessage } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import type { RenewalAlert } from '../core/models';
import { StateViewComponent } from '../shared/state-view.component';
import { daysUntil, formatDate } from '../shared/format';

const STATUS_LABELS: Record<string, string> = {
  PENDING: 'Pendente',
  SENT: 'Enviado',
  DONE: 'Concluído',
  FAILED: 'Falhou',
};

@Component({
  selector: 'app-alerts',
  standalone: true,
  imports: [StateViewComponent],
  template: `
    <h1>Alertas de renovação</h1>
    <p class="intro">
      O motor assíncrono varre as apólices, cria alertas nos marcos de 30/15/7/1 dias
      antes do vencimento e envia cada alerta uma única vez (idempotência).
    </p>
    <div class="toolbar">
      <select [value]="statusFilter()" (change)="onFilter($event)" style="max-width: 220px">
        <option value="">Todos os status</option>
        <option value="PENDING">Pendente</option>
        <option value="SENT">Enviado</option>
        <option value="DONE">Concluído</option>
        <option value="FAILED">Falhou</option>
      </select>
      <span class="spacer"></span>
      @if (auth.canWrite()) {
        <button type="button" class="btn" [disabled]="scanning()" (click)="scan()">
          {{ scanning() ? 'Enfileirando…' : 'Rodar varredura agora' }}
        </button>
      }
    </div>

    @if (notice()) {
      <p class="notice" role="status">{{ notice() }}</p>
    }
    @if (actionError()) {
      <p class="field-error" role="alert">{{ actionError() }}</p>
    }

    <app-state-view
      [loading]="loading()"
      [error]="error()"
      [empty]="!loading() && !error() && alerts().length === 0"
      emptyMessage="Nenhum alerta. Rode a varredura para gerar alertas das apólices vencendo."
      (retry)="load()"
    />

    @if (alerts().length > 0) {
      <section class="card">
        <table>
          <thead>
            <tr>
              <th>Cliente</th><th>Apólice</th><th>Vencimento</th><th>Canal</th>
              <th>Tentativas</th><th>Status</th><th>Ações</th>
            </tr>
          </thead>
          <tbody>
            @for (alert of alerts(); track alert.id) {
              <tr>
                <td>{{ alert.policy?.client?.name ?? '—' }}</td>
                <td>{{ alert.policy?.policyNumber ?? '—' }}</td>
                <td>
                  {{ formatDate(alert.dueDate) }}
                  @if (daysUntil(alert.dueDate) >= 0) {
                    <span class="badge badge-warn">em {{ daysUntil(alert.dueDate) }}d</span>
                  }
                </td>
                <td>{{ alert.channel }}</td>
                <td>{{ alert.attempts }}</td>
                <td>
                  <span
                    class="badge"
                    [class.badge-warn]="alert.status === 'PENDING'"
                    [class.badge-ok]="alert.status === 'SENT' || alert.status === 'DONE'"
                    [class.badge-danger]="alert.status === 'FAILED'"
                  >{{ statusLabels[alert.status] }}</span>
                </td>
                <td>
                  @if (auth.canWrite() && alert.status !== 'DONE') {
                    <button type="button" class="btn btn-secondary btn-small" (click)="markDone(alert)">
                      Marcar concluído
                    </button>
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
      .intro { color: #42566e; max-width: 760px; }
      .notice { color: #14632f; font-weight: 600; }
    `,
  ],
})
export class AlertsComponent implements OnInit {
  private readonly api = inject(ApiService);
  readonly auth = inject(AuthService);
  readonly statusLabels = STATUS_LABELS;
  readonly formatDate = formatDate;
  readonly daysUntil = daysUntil;

  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly actionError = signal<string | null>(null);
  readonly notice = signal<string | null>(null);
  readonly alerts = signal<RenewalAlert[]>([]);
  readonly statusFilter = signal('');
  readonly scanning = signal(false);

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.api.alerts(this.statusFilter()).subscribe({
      next: (page) => {
        this.alerts.set(page.items);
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

  scan(): void {
    this.scanning.set(true);
    this.actionError.set(null);
    this.api.scanRenewals().subscribe({
      next: () => {
        this.scanning.set(false);
        this.notice.set('Varredura enfileirada. O worker processa em segundo plano; atualize em alguns segundos.');
        setTimeout(() => this.load(), 2500);
      },
      error: (err) => {
        this.actionError.set(apiErrorMessage(err));
        this.scanning.set(false);
      },
    });
  }

  markDone(alert: RenewalAlert): void {
    this.api.markAlertDone(alert.id).subscribe({
      next: () => this.load(),
      error: (err) => this.actionError.set(apiErrorMessage(err)),
    });
  }
}
