import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { BusinessError } from '../domain/transitions';

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res, next).catch(next);
  };
}

interface PrismaKnownError {
  code?: string;
  meta?: { target?: string[] };
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof ZodError) {
    return res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: 'Dados inválidos',
      details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
  }
  if (err instanceof BusinessError) {
    return res.status(err.statusCode).json({ error: err.code, message: err.message });
  }
  const prismaError = err as PrismaKnownError;
  if (prismaError?.code === 'P2002') {
    return res.status(409).json({
      error: 'DUPLICATE',
      message: `Registro duplicado: ${(prismaError.meta?.target ?? []).join(', ') || 'campo único'}`,
    });
  }
  if (prismaError?.code === 'P2025') {
    return res.status(404).json({ error: 'NOT_FOUND', message: 'Registro não encontrado' });
  }
  // Nunca vaza stack/detalhes internos para o cliente.
  console.error('[api] erro não tratado:', err);
  return res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Erro interno do servidor' });
}

export function notFound(_req: Request, res: Response) {
  res.status(404).json({ error: 'NOT_FOUND', message: 'Rota não encontrada' });
}
