/** Transições de status permitidas — qualquer outra é erro de negócio (422). */

export type QuoteStatus = 'DRAFT' | 'SENT' | 'APPROVED' | 'REJECTED' | 'EXPIRED' | 'CONVERTED';

const QUOTE_TRANSITIONS: Record<QuoteStatus, QuoteStatus[]> = {
  DRAFT: ['SENT', 'REJECTED'],
  SENT: ['APPROVED', 'REJECTED', 'EXPIRED'],
  APPROVED: ['CONVERTED', 'EXPIRED'],
  REJECTED: [],
  EXPIRED: [],
  CONVERTED: [],
};

export function canTransitionQuote(from: QuoteStatus, to: QuoteStatus): boolean {
  return QUOTE_TRANSITIONS[from]?.includes(to) ?? false;
}

export class BusinessError extends Error {
  constructor(
    message: string,
    public readonly statusCode = 422,
    public readonly code = 'BUSINESS_RULE',
  ) {
    super(message);
    this.name = 'BusinessError';
  }
}

export function assertQuoteTransition(from: QuoteStatus, to: QuoteStatus): void {
  if (!canTransitionQuote(from, to)) {
    throw new BusinessError(`Cotação em ${from} não pode ir para ${to}`, 422, 'INVALID_TRANSITION');
  }
}
