/** Extrai mensagem amigável de um erro HTTP da API. */
export function apiErrorMessage(err: unknown): string {
  const e = err as { error?: { message?: string }; message?: string; status?: number };
  if (e?.status === 0) return 'Não foi possível falar com a API. Ela está rodando em localhost:3333?';
  return e?.error?.message ?? e?.message ?? 'Erro inesperado. Tente novamente.';
}
