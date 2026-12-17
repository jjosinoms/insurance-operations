import { Routes } from '@angular/router';
import { authGuard } from './core/auth.guard';

export const routes: Routes = [
  {
    path: 'login',
    loadComponent: () => import('./features/login.component').then((m) => m.LoginComponent),
  },
  {
    path: '',
    canActivate: [authGuard],
    loadComponent: () => import('./features/shell.component').then((m) => m.ShellComponent),
    children: [
      { path: '', redirectTo: 'dashboard', pathMatch: 'full' },
      {
        path: 'dashboard',
        loadComponent: () =>
          import('./features/dashboard.component').then((m) => m.DashboardComponent),
      },
      {
        path: 'clientes',
        loadComponent: () =>
          import('./features/clients.component').then((m) => m.ClientsComponent),
      },
      {
        path: 'cotacoes',
        loadComponent: () => import('./features/quotes.component').then((m) => m.QuotesComponent),
      },
      {
        path: 'cotacoes/nova',
        loadComponent: () =>
          import('./features/quote-wizard.component').then((m) => m.QuoteWizardComponent),
      },
      {
        path: 'apolices',
        loadComponent: () =>
          import('./features/policies.component').then((m) => m.PoliciesComponent),
      },
      {
        path: 'alertas',
        loadComponent: () => import('./features/alerts.component').then((m) => m.AlertsComponent),
      },
      {
        path: 'relatorios',
        loadComponent: () =>
          import('./features/reports.component').then((m) => m.ReportsComponent),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
