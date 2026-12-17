import { Component, input, output } from '@angular/core';

/** Estados consistentes de loading / erro / vazio usados em todas as telas. */
@Component({
  selector: 'app-state-view',
  standalone: true,
  template: `
    @if (loading()) {
      <div class="state" role="status">Carregando…</div>
    } @else if (error()) {
      <div class="state state-error" role="alert">
        <p>{{ error() }}</p>
        <button type="button" class="btn" (click)="retry.emit()">Tentar novamente</button>
      </div>
    } @else if (empty()) {
      <div class="state">{{ emptyMessage() }}</div>
    }
  `,
  styles: [
    `
      .state {
        padding: 2rem;
        text-align: center;
        color: #5b6b7f;
        border: 1px dashed #c9d4e3;
        border-radius: 12px;
        background: #f8fafc;
      }
      .state-error {
        color: #8c1d18;
        border-color: #e5b4b0;
        background: #fdf3f2;
      }
    `,
  ],
})
export class StateViewComponent {
  readonly loading = input(false);
  readonly error = input<string | null>(null);
  readonly empty = input(false);
  readonly emptyMessage = input('Nada por aqui ainda.');
  readonly retry = output<void>();
}
