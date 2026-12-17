import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService, apiErrorMessage } from '../core/api.service';
import type { Dashboard } from '../core/models';
import { StateViewComponent } from '../shared/state-view.component';
import { formatBrl } from '../shared/format';

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [RouterLink, StateViewComponent],
  template: `
    <h1>Dashboard</h1>
    <app-state-view [loading]="loading()" [error]="error()" (retry)="load()" />
    @if (data(); as d) {
      <section class="grid">
        <article class="card metric"><span>Clientes</span><strong>{{ d.clients }}</strong></article>
        <article class="card metric"><span>Cotações abertas</span><strong>{{ d.openQuotes }}</strong></article>
        <article class="card metric"><span>Apólices ativas</span><strong>{{ d.activePolicies }}</strong></article>
        <article class="card metric warn">
          <span>Vencem em 30 dias</span><strong>{{ d.expiringNext30Days }}</strong>
        </article>
        <article class="card metric warn">
          <span>Alertas pendentes</span><strong>{{ d.pendingAlerts }}</strong>
        </article>
        <article class="card metric">
          <span>Prêmio da carteira ativa</span><strong>{{ formatBrl(d.activePremiumTotal) }}</strong>
        </article>
      </section>
      <section class="card actions">
        <h2>Ações rápidas</h2>
        <div class="toolbar">
          <a class="btn" routerLink="/cotacoes/nova">Nova cotação</a>
          <a class="btn btn-secondary" routerLink="/alertas">Ver alertas de renovação</a>
          <a class="btn btn-secondary" routerLink="/relatorios">Gerar relatório</a>
        </div>
      </section>
    }
  `,
  styles: [
    `
      .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 1rem; margin-bottom: 1rem; }
      .metric span { color: #5b6b7f; font-size: 0.88rem; }
      .metric strong { display: block; font-size: 1.9rem; margin-top: 0.35rem; }
      .metric.warn strong { color: #b26a00; }
    `,
  ],
})
export class DashboardComponent implements OnInit {
  private readonly api = inject(ApiService);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly data = signal<Dashboard | null>(null);
  readonly formatBrl = formatBrl;

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.api.dashboard().subscribe({
      next: (data) => {
        this.data.set(data);
        this.loading.set(false);
      },
      error: (err) => {
        this.error.set(apiErrorMessage(err));
        this.loading.set(false);
      },
    });
  }
}
