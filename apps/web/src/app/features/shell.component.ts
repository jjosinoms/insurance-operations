import { Component, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../core/auth.service';

@Component({
  selector: 'app-shell',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  template: `
    <div class="layout">
      <aside class="sidebar">
        <div class="brand">Insurance<br />Operations</div>
        <nav>
          <a routerLink="/dashboard" routerLinkActive="active">Dashboard</a>
          <a routerLink="/clientes" routerLinkActive="active">Clientes</a>
          <a routerLink="/cotacoes" routerLinkActive="active">Cotações</a>
          <a routerLink="/apolices" routerLinkActive="active">Apólices</a>
          <a routerLink="/alertas" routerLinkActive="active">Alertas de renovação</a>
          <a routerLink="/relatorios" routerLinkActive="active">Relatórios</a>
        </nav>
        <div class="user-box">
          <div>{{ auth.user()?.name }}</div>
          <small>{{ auth.user()?.email }} · {{ auth.user()?.role }}</small>
          <button type="button" class="btn btn-secondary btn-small" (click)="logout()">Sair</button>
        </div>
      </aside>
      <main class="content"><router-outlet /></main>
    </div>
  `,
  styles: [
    `
      .layout { display: grid; grid-template-columns: 240px 1fr; min-height: 100vh; }
      .sidebar {
        background: #0f2c4d; color: #dce9f7; padding: 1.5rem 1rem;
        display: flex; flex-direction: column; gap: 1.5rem;
      }
      .brand { font-size: 1.3rem; font-weight: 800; line-height: 1.15; color: #fff; }
      nav { display: grid; gap: 0.35rem; }
      nav a { color: #dce9f7; text-decoration: none; padding: 0.55rem 0.75rem; border-radius: 8px; }
      nav a:hover, nav a.active { background: rgba(255, 255, 255, 0.14); color: #fff; }
      .user-box { margin-top: auto; display: grid; gap: 0.4rem; font-size: 0.9rem; }
      .content { padding: 1.75rem; max-width: 1200px; width: 100%; margin: 0 auto; }
      @media (max-width: 820px) {
        .layout { grid-template-columns: 1fr; }
        .sidebar { flex-direction: row; flex-wrap: wrap; align-items: center; }
        nav { display: flex; flex-wrap: wrap; }
        .user-box { margin-top: 0; }
      }
    `,
  ],
})
export class ShellComponent {
  readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  logout(): void {
    this.auth.logout();
    void this.router.navigate(['/login']);
  }
}
