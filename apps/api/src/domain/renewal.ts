/** Regras da janela de renovação de apólices. */

export type PolicyStatus = 'ACTIVE' | 'EXPIRING' | 'EXPIRED' | 'RENEWED' | 'CANCELLED';

/** Quantos dias antes do vencimento a apólice entra em janela de renovação. */
export const RENEWAL_WINDOW_DAYS = 45;

/** Marcos (dias antes do vencimento) em que um alerta de renovação é gerado. */
export const ALERT_MILESTONES_DAYS = [30, 15, 7, 1] as const;

const DAY_MS = 24 * 60 * 60 * 1000;

export function daysUntil(date: Date, now: Date): number {
  return Math.ceil((date.getTime() - now.getTime()) / DAY_MS);
}

export function isInRenewalWindow(endDate: Date, now: Date): boolean {
  const days = daysUntil(endDate, now);
  return days >= 0 && days <= RENEWAL_WINDOW_DAYS;
}

/**
 * Status derivado da data. RENEWED/CANCELLED são terminais e nunca
 * são sobrescritos pela passagem do tempo.
 */
export function derivePolicyStatus(
  current: PolicyStatus,
  endDate: Date,
  now: Date,
): PolicyStatus {
  if (current === 'RENEWED' || current === 'CANCELLED') return current;
  const days = daysUntil(endDate, now);
  if (days < 0) return 'EXPIRED';
  if (days <= RENEWAL_WINDOW_DAYS) return 'EXPIRING';
  return 'ACTIVE';
}

/**
 * Chave de idempotência de um alerta: mesma apólice + mesmo marco
 * nunca gera dois alertas, mesmo se o job rodar várias vezes.
 */
export function alertIdempotencyKey(policyId: string, milestoneDays: number): string {
  return `renewal-alert:${policyId}:${milestoneDays}d`;
}

/** Marcos cujo alerta já deveria existir para uma apólice que vence em `endDate`. */
export function dueMilestones(endDate: Date, now: Date): number[] {
  const days = daysUntil(endDate, now);
  return ALERT_MILESTONES_DAYS.filter((m) => days <= m && days >= -7);
}
