import { Component, OnInit, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { debounceTime, distinctUntilChanged } from 'rxjs';
import { ApiService, apiErrorMessage } from '../core/api.service';
import { PRODUCT_LABELS, type Client, type PremiumPreview } from '../core/models';
import { formatBrl } from '../shared/format';

/**
 * Formulário reativo multi-etapa de cotação:
 * 1) cliente e produto  2) cobertura e risco (com preview de prêmio da API)
 * 3) revisão e confirmação.
 */
@Component({
  selector: 'app-quote-wizard',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink],
  template: `
    <h1>Nova cotação</h1>
    <ol class="steps">
      <li [class.active]="step() === 1">1. Cliente e produto</li>
      <li [class.active]="step() === 2">2. Cobertura e risco</li>
      <li [class.active]="step() === 3">3. Revisão</li>
    </ol>

    <form class="card wizard" [formGroup]="form" (ngSubmit)="submit()">
      @if (step() === 1) {
        <div>
          <label for="clientId">Cliente</label>
          <select id="clientId" formControlName="clientId">
            <option value="">Selecione…</option>
            @for (client of clients(); track client.id) {
              <option [value]="client.id">{{ client.name }} ({{ client.document }})</option>
            }
          </select>
          @if (form.controls.clientId.touched && form.controls.clientId.invalid) {
            <p class="field-error">Selecione o cliente.</p>
          }
        </div>
        <div>
          <label for="productType">Produto</label>
          <select id="productType" formControlName="productType">
            @for (entry of productEntries; track entry[0]) {
              <option [value]="entry[0]">{{ entry[1] }}</option>
            }
          </select>
        </div>
      }

      @if (step() === 2) {
        <div>
          <label for="coverageAmount">Valor de cobertura (R$)</label>
          <input id="coverageAmount" type="number" min="1" formControlName="coverageAmount" />
          @if (form.controls.coverageAmount.touched && form.controls.coverageAmount.invalid) {
            <p class="field-error">Informe um valor de cobertura válido.</p>
          }
        </div>
        <div>
          <label for="riskScore">Perfil de risco (1 = baixo, 10 = alto): {{ form.controls.riskScore.value }}</label>
          <input id="riskScore" type="range" min="1" max="10" step="1" formControlName="riskScore" />
        </div>
        <div>
          <label for="installments">Parcelas</label>
          <select id="installments" formControlName="installments">
            @for (n of installmentOptions; track n) {
              <option [value]="n">{{ n }}x</option>
            }
          </select>
        </div>
        <div>
          <label for="validUntil">Validade da cotação</label>
          <input id="validUntil" type="date" formControlName="validUntil" />
        </div>
        <div>
          <label for="notes">Observações</label>
          <textarea id="notes" rows="3" formControlName="notes"></textarea>
        </div>

        <section class="preview" aria-live="polite">
          <h2>Prêmio estimado (calculado pela API)</h2>
          @if (previewLoading()) {
            <p>Calculando…</p>
          } @else if (preview(); as p) {
            <p class="premium">{{ formatBrl(p.premium) }}</p>
            <p>
              Taxa-base {{ (p.baseRate * 100).toFixed(2) }}% · fator de risco {{ p.riskFactor }} ·
              fator de parcelamento {{ p.installmentFactor }} ·
              parcela de {{ formatBrl(p.installmentValue) }}
            </p>
          } @else {
            <p>Preencha cobertura e risco para ver a estimativa.</p>
          }
        </section>
      }

      @if (step() === 3) {
        <section class="review">
          <h2>Confira antes de salvar</h2>
          <dl>
            <dt>Cliente</dt><dd>{{ selectedClientName() }}</dd>
            <dt>Produto</dt><dd>{{ productLabels[form.controls.productType.value] }}</dd>
            <dt>Cobertura</dt><dd>{{ formatBrl(form.controls.coverageAmount.value) }}</dd>
            <dt>Risco</dt><dd>{{ form.controls.riskScore.value }}/10</dd>
            <dt>Parcelas</dt><dd>{{ form.controls.installments.value }}x</dd>
            <dt>Prêmio estimado</dt>
            <dd>{{ preview() ? formatBrl(preview()!.premium) : '—' }}</dd>
          </dl>
          <p class="hint">O prêmio final é sempre recalculado e gravado pelo servidor.</p>
        </section>
      }

      @if (error()) {
        <p class="field-error" role="alert">{{ error() }}</p>
      }

      <div class="toolbar">
        <a class="btn btn-secondary" routerLink="/cotacoes">Cancelar</a>
        <span class="spacer"></span>
        @if (step() > 1) {
          <button type="button" class="btn btn-secondary" (click)="back()">Voltar</button>
        }
        @if (step() < 3) {
          <button type="button" class="btn" [disabled]="!canAdvance()" (click)="next()">Continuar</button>
        } @else {
          <button type="submit" class="btn" [disabled]="form.invalid || saving()">
            {{ saving() ? 'Salvando…' : 'Salvar cotação' }}
          </button>
        }
      </div>
    </form>
  `,
  styles: [
    `
      .steps { display: flex; gap: 1rem; list-style: none; padding: 0; margin: 0 0 1rem; flex-wrap: wrap; }
      .steps li { padding: 0.45rem 0.9rem; border-radius: 999px; background: #dbe4f0; color: #42566e; font-weight: 600; }
      .steps li.active { background: #1458b4; color: #fff; }
      .wizard { display: grid; gap: 1rem; max-width: 720px; }
      .preview { background: #f2f7fd; border: 1px solid #cfe0f5; border-radius: 12px; padding: 1rem; }
      .premium { font-size: 1.8rem; font-weight: 800; margin: 0.25rem 0; }
      .review dl { display: grid; grid-template-columns: 180px 1fr; gap: 0.4rem 1rem; }
      .review dt { font-weight: 700; color: #42566e; }
      .review dd { margin: 0; }
      .hint { color: #5b6b7f; font-size: 0.88rem; }
    `,
  ],
})
export class QuoteWizardComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly fb = inject(FormBuilder);
  private readonly router = inject(Router);

  readonly productLabels = PRODUCT_LABELS;
  readonly productEntries = Object.entries(PRODUCT_LABELS);
  readonly installmentOptions = [1, 2, 3, 4, 6, 10, 12];
  readonly formatBrl = formatBrl;

  readonly step = signal(1);
  readonly clients = signal<Client[]>([]);
  readonly preview = signal<PremiumPreview | null>(null);
  readonly previewLoading = signal(false);
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);

  readonly form = this.fb.nonNullable.group({
    clientId: ['', [Validators.required]],
    productType: ['AUTO' as keyof typeof PRODUCT_LABELS, [Validators.required]],
    coverageAmount: [100000, [Validators.required, Validators.min(1)]],
    riskScore: [5, [Validators.required, Validators.min(1), Validators.max(10)]],
    installments: [10, [Validators.required, Validators.min(1), Validators.max(12)]],
    validUntil: [
      new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10),
      [Validators.required],
    ],
    notes: [''],
  });

  ngOnInit(): void {
    this.api.clients(1, '').subscribe({
      next: (page) => this.clients.set(page.items),
      error: (err) => this.error.set(apiErrorMessage(err)),
    });
    this.form.valueChanges
      .pipe(debounceTime(350), distinctUntilChanged((a, b) => JSON.stringify(a) === JSON.stringify(b)))
      .subscribe(() => this.refreshPreview());
    this.refreshPreview();
  }

  canAdvance(): boolean {
    if (this.step() === 1) {
      return this.form.controls.clientId.valid && this.form.controls.productType.valid;
    }
    return (
      this.form.controls.coverageAmount.valid &&
      this.form.controls.riskScore.valid &&
      this.form.controls.installments.valid &&
      this.form.controls.validUntil.valid
    );
  }

  next(): void {
    if (!this.canAdvance()) {
      this.form.markAllAsTouched();
      return;
    }
    this.step.update((s) => Math.min(3, s + 1));
  }

  back(): void {
    this.step.update((s) => Math.max(1, s - 1));
  }

  selectedClientName(): string {
    const id = this.form.controls.clientId.value;
    return this.clients().find((c) => c.id === id)?.name ?? '—';
  }

  private refreshPreview(): void {
    const { productType, coverageAmount, riskScore, installments } = this.form.getRawValue();
    if (!coverageAmount || coverageAmount <= 0) {
      this.preview.set(null);
      return;
    }
    this.previewLoading.set(true);
    this.api
      .previewPremium({
        productType,
        coverageAmount: Number(coverageAmount),
        riskScore: Number(riskScore),
        installments: Number(installments),
      })
      .subscribe({
        next: (preview) => {
          this.preview.set(preview);
          this.previewLoading.set(false);
        },
        error: () => this.previewLoading.set(false),
      });
  }

  submit(): void {
    if (this.form.invalid || this.saving()) return;
    this.saving.set(true);
    this.error.set(null);
    const raw = this.form.getRawValue();
    this.api
      .createQuote({
        clientId: raw.clientId,
        productType: raw.productType,
        coverageAmount: Number(raw.coverageAmount),
        riskScore: Number(raw.riskScore),
        installments: Number(raw.installments),
        validUntil: new Date(raw.validUntil).toISOString(),
        notes: raw.notes || undefined,
      })
      .subscribe({
        next: () => void this.router.navigate(['/cotacoes']),
        error: (err) => {
          this.error.set(apiErrorMessage(err));
          this.saving.set(false);
        },
      });
  }
}
