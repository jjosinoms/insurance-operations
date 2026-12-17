import { describe, expect, it } from 'vitest';
import { daysUntil, formatBrl, formatDate } from '../src/app/shared/format';
import { apiErrorMessage } from '../src/app/core/errors';

describe('formatadores', () => {
  it('formata moeda em BRL a partir de string ou número', () => {
    expect(formatBrl('4500')).toContain('4.500');
    expect(formatBrl(1234.5)).toContain('1.234');
  });

  it('formata data em pt-BR e calcula dias restantes', () => {
    expect(formatDate('2026-12-17T12:00:00Z')).toMatch(/17\/12\/2026/);
    const inFiveDays = new Date(Date.now() + 5 * 86400000).toISOString();
    expect(daysUntil(inFiveDays)).toBe(5);
  });
});

describe('mensagens de erro da API', () => {
  it('usa a mensagem do servidor quando existe', () => {
    expect(apiErrorMessage({ status: 409, error: { message: 'Registro duplicado' } })).toBe(
      'Registro duplicado',
    );
  });

  it('orienta quando a API está fora do ar', () => {
    expect(apiErrorMessage({ status: 0 })).toContain('localhost:3333');
  });
});
