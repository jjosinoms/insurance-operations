import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config';

export type Role = 'ADMIN' | 'BROKER' | 'VIEWER';

export interface AuthUser {
  id: string;
  email: string;
  role: Role;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function signToken(user: AuthUser): string {
  return jwt.sign({ email: user.email, role: user.role }, config.jwtSecret(), {
    subject: user.id,
    expiresIn: config.jwtExpiresIn as jwt.SignOptions['expiresIn'],
  });
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'UNAUTHORIZED', message: 'Token ausente' });
  }
  try {
    const payload = jwt.verify(header.slice('Bearer '.length), config.jwtSecret()) as jwt.JwtPayload;
    req.user = { id: String(payload.sub), email: String(payload.email), role: payload.role as Role };
    return next();
  } catch {
    return res.status(401).json({ error: 'UNAUTHORIZED', message: 'Token inválido ou expirado' });
  }
}

/** VIEWER é somente leitura; mutações exigem ADMIN ou BROKER. */
export function requireWrite(req: Request, res: Response, next: NextFunction) {
  if (!req.user || req.user.role === 'VIEWER') {
    return res.status(403).json({ error: 'FORBIDDEN', message: 'Perfil sem permissão de escrita' });
  }
  return next();
}

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.user || req.user.role !== 'ADMIN') {
    return res.status(403).json({ error: 'FORBIDDEN', message: 'Apenas administradores' });
  }
  return next();
}
