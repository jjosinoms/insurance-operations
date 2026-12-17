import { describe, expect, it } from 'vitest';
import { calculatePremium, installmentFactor, riskFactor } from '../src/domain/premium';
import { isValidCnpj, isValidCpf, isValidDocument } from '../src/domain/documents';
import {
  alertIdempotencyKey,
  derivePolicyStatus,
  dueMilestones,
  isInRenewalWindow,
} from '../src/domain/renewal';
import { canTransitionQuote } from '../src/domain/transitions';

describe('cálculo de prêmio', () => {
  it('calcula prêmio de auto com risco médio à vista', () => {
    const result = calculatePremium({
      productType: 'AUTO',
      coverageAmount: 100_000,
      riskScore: 5,
      installments: 1,
    });
    // 100000 * 4,5% * 1,00 * 1,00
    expect(result.premium).toBe(4500);
    expect(result.installmentValue).toBe(4500);
  });

  it('risco alto e parcelamento aumentam o prêmio de forma transparente', () => {
    const result = calculatePremium({
      productType: 'AUTO',
      coverageAmount: 100_000,
      riskScore: 10,
      installments: 12,
    });
    expect(result.riskFactor).toBe(1.25);
    expect(result.installmentFactor).toBeCloseTo(1.09, 2);
    expect(result.premium).toBeCloseTo(100_000 * 0.045 * 1.25 * 1.088, 1);
  });

  it('rejeita entradas fora do intervalo', () => {
    expect(() => riskFactor(0)).toThrow();
    expect(() => riskFactor(11)).toThrow();
    expect(() => installmentFactor(13)).toThrow();
    expect(() =>
      calculatePremium({ productType: 'HOME', coverageAmount: -1, riskScore: 5, installments: 1 }),
    ).toThrow();
  });
});

describe('documentos', () => {
  it('valida CPF e CNPJ pelos dígitos verificadores', () => {
    expect(isValidCpf('529.982.247-25')).toBe(true);
    expect(isValidCpf('529.982.247-26')).toBe(false);
    expect(isValidCpf('111.111.111-11')).toBe(false);
    expect(isValidCnpj('11.222.333/0001-81')).toBe(true);
    expect(isValidCnpj('11.222.333/0001-82')).toBe(false);
    expect(isValidDocument('123')).toBe(false);
  });
});

describe('janela de renovação', () => {
  const now = new Date('2026-12-17T12:00:00Z');

  it('deriva status pela data sem sobrescrever estados terminais', () => {
    expect(derivePolicyStatus('ACTIVE', new Date('2027-06-01'), now)).toBe('ACTIVE');
    expect(derivePolicyStatus('ACTIVE', new Date('2027-01-10'), now)).toBe('EXPIRING');
    expect(derivePolicyStatus('EXPIRING', new Date('2026-12-01'), now)).toBe('EXPIRED');
    expect(derivePolicyStatus('RENEWED', new Date('2026-12-01'), now)).toBe('RENEWED');
    expect(derivePolicyStatus('CANCELLED', new Date('2027-06-01'), now)).toBe('CANCELLED');
  });

  it('identifica janela e marcos de alerta devidos', () => {
    expect(isInRenewalWindow(new Date('2027-01-15'), now)).toBe(true);
    expect(isInRenewalWindow(new Date('2027-03-01'), now)).toBe(false);
    // Vence em ~6 dias: marcos de 30/15/7 já devidos, o de 1 ainda não.
    expect(dueMilestones(new Date('2026-12-23T12:00:00Z'), now)).toEqual([30, 15, 7]);
    expect(alertIdempotencyKey('pol1', 7)).toBe('renewal-alert:pol1:7d');
  });
});

describe('transições de cotação', () => {
  it('permite apenas o fluxo válido', () => {
    expect(canTransitionQuote('DRAFT', 'SENT')).toBe(true);
    expect(canTransitionQuote('SENT', 'APPROVED')).toBe(true);
    expect(canTransitionQuote('APPROVED', 'CONVERTED')).toBe(true);
    expect(canTransitionQuote('DRAFT', 'CONVERTED')).toBe(false);
    expect(canTransitionQuote('REJECTED', 'SENT')).toBe(false);
  });
});
