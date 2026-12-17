import { Component, OnInit, inject, signal } from '@angular/core';
import { ApiService, apiErrorMessage } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import { PRODUCT_LABELS, type Policy } from '../core/models';
import { StateViewComponent } from '../shared/state-view.component';
import { daysUntil, formatBrl, formatDate } from '../shared/format';

const STATUS_LABELS: Record<string, string> = {
  ACTIVE: 'Ativa',
  EXPIRING: 'Vencendo',
  EXPIRED: 'Vencida',
  RENEWED: 'Renovada',
  CANCELLED: 'Cancelada',
};

@Component({
  selector: 'app-policies',
  standalone: true,
  imports: [StateViewComponent],
  template: `
    <h1>Apólices</h1>
    <div class="toolbar">
      <input
        type="search"
        placeholder="Buscar por número ou cliente"
        [value]="search()"
        (input)="onSearch($event)"
        style="max-width: 320px"
      />
      <select [value]="statusFilter()" (change)="onFilter($event)" style="max-width: 220px">
        <option value="">Todos os status</option>
        <option value="ACTIVE">Ativa</option>
        <option value="EXPIRING">Vencendo</option>
        <option value="EXPIRED">Vencida</option>
        <option value="RENEWED">Renovada</option>
      </select>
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
      [empty]="!loading() && !error() && policies().length === 0"
      emptyMessage="Nenhuma apólice encontrada."
      (retry)="load()"
    />

    @if (policies().length > 0) {
      <section class="card">
        <table>
          <thead>
            <tr>
              <th>Número</th><th>Cliente</th><th>Produto</th><th>Seguradora</th>
              <th>Prêmio</th><th>Vencimento</th><th>Status</th><th>Ações</th>
            </tr>
          </thead>
          <tbody>
            @for (policy of policies(); track policy.id) {
              <tr>
                <td>{{ policy.policyNumber }}</td>
                <td>{{ policy.client?.name ?? '—' }}</td>
                <td>{{ productLabels[policy.productType] }}</td>
                <td>{{ policy.insurer }}</td>
                <td>{{ formatBrl(policy.premium) }}</td>
                <td>
                  {{ formatDate(policy.endDate) }}
                  @if (daysUntil(policy.endDate) >= 0 && daysUntil(policy.endDate) <= 45) {
                    <span class="badge badge-warn">em {{ daysUntil(policy.endDate) }}d</span>
                  }
                </td>
                <td>
                  <span
                    class="badge"
                    [class.badge-warn]="policy.status === 'EXPIRING'"
                    [class.badge-danger]="policy.status === 'EXPIRED'"
                    [class.badge-ok]="policy.status === 'ACTIVE'"
                  >{{ statusLabels[policy.status] }}</span>
                </td>
                <td>
                  @if (auth.canWrite() && (policy.status === 'EXPIRING' || policy.status === 'EXPIRED' || policy.status === 'ACTIVE')) {
                    <button type="button" class="btn btn-secondary btn-small" (click)="renew(policy)">
                      Renovar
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
  styles: [`.notice { color: #14632f; font-weight: 600; }`],
})
export class PoliciesComponent implements OnInit {
  private readonly api = inject(ApiService);
  readonly auth = inject(AuthService);
  readonly productLabels = PRODUCT_LABELS;
  readonly statusLabels = STATUS_LABELS;
  readonly formatBrl = formatBrl;
  readonly formatDate = formatDate;
  readonly daysUntil = daysUntil;

  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly actionError = signal<string | null>(null);
  readonly notice = signal<string | null>(null);
  readonly policies = signal<Policy[]>([]);
  readonly statusFilter = signal('');
  readonly search = signal('');

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.api.policies(this.statusFilter(), this.search()).subscribe({
      next: (page) => {
        this.policies.set(page.items);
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

  onSearch(event: Event): void {
    this.search.set((event.target as HTMLInputElement).value);
    this.load();
  }

  renew(policy: Policy): void {
    const policyNumber = window.prompt('Número da nova apólice:', `${policy.policyNumber}-R`);
    if (!policyNumber) return;
    const premiumRaw = window.prompt('Novo prêmio anual (R$):', String(Number(policy.premium)));
    const premium = Number(premiumRaw);
    if (!premium || premium <= 0) return;
    const start = new Date(Math.max(Date.now(), new Date(policy.endDate).getTime()));
    const end = new Date(start.getTime() + 365 * 86400000);
    this.actionError.set(null);
    this.api
      .renewPolicy(policy.id, {
        policyNumber,
        premium,
        startDate: start.toISOString(),
        endDate: end.toISOString(),
        version: policy.version,
      })
      .subscribe({
        next: (renewed) => {
          this.notice.set(`Apólice renovada: ${renewed.policyNumber}.`);
          this.load();
        },
        error: (err) => this.actionError.set(apiErrorMessage(err)),
      });
  }
}
