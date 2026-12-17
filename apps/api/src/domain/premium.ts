/**
 * Cálculo de prêmio simplificado e transparente (projeto de portfólio).
 *
 * prêmio = cobertura × taxa-base do produto × fator de risco × fator de parcelamento
 *
 * As taxas são ilustrativas e ficam explícitas aqui para qualquer pessoa
 * auditar o cálculo — nenhuma seguradora real usa exatamente esta tabela.
 */

export type ProductType = 'AUTO' | 'HOME' | 'LIFE' | 'HEALTH' | 'BUSINESS';

/** Taxa-base anual sobre o valor de cobertura, por produto. */
export const BASE_RATES: Record<ProductType, number> = {
  AUTO: 0.045,
  HOME: 0.008,
  LIFE: 0.006,
  HEALTH: 0.12,
  BUSINESS: 0.02,
};

export interface PremiumInput {
  productType: ProductType;
  coverageAmount: number;
  /** 1 = risco baixo, 10 = risco alto. */
  riskScore: number;
  installments: number;
}

export interface PremiumBreakdown {
  baseRate: number;
  riskFactor: number;
  installmentFactor: number;
  premium: number;
  installmentValue: number;
}

/** Risco 1 → 0.80×, risco 5 → 1.00×, risco 10 → 1.25× (linear). */
export function riskFactor(riskScore: number): number {
  if (!Number.isInteger(riskScore) || riskScore < 1 || riskScore > 10) {
    throw new Error('riskScore deve ser inteiro entre 1 e 10');
  }
  return 0.75 + riskScore * 0.05;
}

/** À vista sem acréscimo; parcelado tem custo financeiro simples de 0,8% ao mês. */
export function installmentFactor(installments: number): number {
  if (!Number.isInteger(installments) || installments < 1 || installments > 12) {
    throw new Error('installments deve ser inteiro entre 1 e 12');
  }
  if (installments === 1) return 1;
  return 1 + 0.008 * (installments - 1);
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function calculatePremium(input: PremiumInput): PremiumBreakdown {
  if (!(input.coverageAmount > 0) || input.coverageAmount > 100_000_000) {
    throw new Error('coverageAmount fora do intervalo suportado');
  }
  const baseRate = BASE_RATES[input.productType];
  const rf = riskFactor(input.riskScore);
  const inf = installmentFactor(input.installments);
  const premium = round2(input.coverageAmount * baseRate * rf * inf);
  return {
    baseRate,
    riskFactor: round2(rf),
    installmentFactor: round2(inf),
    premium,
    installmentValue: round2(premium / input.installments),
  };
}
