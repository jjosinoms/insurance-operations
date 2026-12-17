import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import type { PrismaClient } from '@prisma/client';
import { asyncHandler } from './errors';
import { requireAdmin, requireAuth, requireWrite, signToken } from './auth';
import { pageResponse, parsePagination } from './pagination';
import { isValidDocument, onlyDigits } from '../domain/documents';
import { calculatePremium } from '../domain/premium';
import { assertQuoteTransition, BusinessError } from '../domain/transitions';
import { derivePolicyStatus } from '../domain/renewal';
import type { JobProducer } from '../queue/producer';

const productType = z.enum(['AUTO', 'HOME', 'LIFE', 'HEALTH', 'BUSINESS']);

// Hash fictício para equalizar o tempo de resposta quando o e-mail não existe.
const DUMMY_HASH = '$2b$10$abcdefghijklmnopqrstuuVzvJqJqJqJqJqJqJqJqJqJqJqJqJq';

export function createRoutes(db: PrismaClient, producer: JobProducer): Router {
  const router = Router();

  // ---------- Autenticação ----------
  router.post(
    '/auth/login',
    asyncHandler(async (req, res) => {
      const body = z
        .object({ email: z.email(), password: z.string().min(1).max(200) })
        .parse(req.body);
      const user = await db.user.findUnique({ where: { email: body.email.toLowerCase() } });
      const ok = await bcrypt.compare(body.password, user?.passwordHash ?? DUMMY_HASH);
      if (!user || !ok) {
        return res.status(401).json({ error: 'INVALID_CREDENTIALS', message: 'E-mail ou senha inválidos' });
      }
      const authUser = { id: user.id, email: user.email, role: user.role };
      return res.json({ token: signToken(authUser), user: { ...authUser, name: user.name } });
    }),
  );

  router.use(requireAuth);

  router.get('/auth/me', (req, res) => res.json({ user: req.user }));

  // ---------- Dashboard ----------
  router.get(
    '/dashboard',
    asyncHandler(async (_req, res) => {
      const now = new Date();
      const in30 = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
      const [clients, openQuotes, activePolicies, expiring, pendingAlerts, premiumAgg] =
        await Promise.all([
          db.client.count(),
          db.quote.count({ where: { status: { in: ['DRAFT', 'SENT', 'APPROVED'] } } }),
          db.policy.count({ where: { status: { in: ['ACTIVE', 'EXPIRING'] } } }),
          db.policy.count({
            where: { status: { in: ['ACTIVE', 'EXPIRING'] }, endDate: { gte: now, lte: in30 } },
          }),
          db.renewalAlert.count({ where: { status: 'PENDING' } }),
          db.policy.aggregate({
            where: { status: { in: ['ACTIVE', 'EXPIRING'] } },
            _sum: { premium: true },
          }),
        ]);
      res.json({
        clients,
        openQuotes,
        activePolicies,
        expiringNext30Days: expiring,
        pendingAlerts,
        activePremiumTotal: Number(premiumAgg._sum.premium ?? 0),
      });
    }),
  );

  // ---------- Clientes ----------
  const clientSchema = z.object({
    name: z.string().trim().min(2).max(160),
    document: z
      .string()
      .trim()
      .refine(isValidDocument, 'CPF/CNPJ inválido'),
    email: z.email(),
    phone: z.string().trim().max(30).optional(),
    city: z.string().trim().max(120).optional(),
    state: z.string().trim().length(2).optional(),
  });

  router.get(
    '/clients',
    asyncHandler(async (req, res) => {
      const { page, pageSize, search, skip, take } = parsePagination(req);
      const where = search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' as const } },
              { document: { contains: onlyDigits(search) || search } },
              { email: { contains: search, mode: 'insensitive' as const } },
            ],
          }
        : {};
      const [items, total] = await Promise.all([
        db.client.findMany({ where, orderBy: { name: 'asc' }, skip, take }),
        db.client.count({ where }),
      ]);
      res.json(pageResponse(items, total, page, pageSize));
    }),
  );

  router.post(
    '/clients',
    requireWrite,
    asyncHandler(async (req, res) => {
      const body = clientSchema.parse(req.body);
      const client = await db.client.create({
        data: { ...body, document: onlyDigits(body.document), state: body.state?.toUpperCase() },
      });
      res.status(201).json(client);
    }),
  );

  router.get(
    '/clients/:id',
    asyncHandler(async (req, res) => {
      const client = await db.client.findUnique({
        where: { id: String(req.params.id) },
        include: {
          quotes: { orderBy: { createdAt: 'desc' }, take: 20 },
          policies: { orderBy: { endDate: 'asc' }, take: 20 },
        },
      });
      if (!client) throw new BusinessError('Cliente não encontrado', 404, 'NOT_FOUND');
      res.json(client);
    }),
  );

  // ---------- Cotações ----------
  const quoteSchema = z.object({
    clientId: z.string().min(1),
    productType,
    coverageAmount: z.number().positive().max(100_000_000),
    riskScore: z.number().int().min(1).max(10),
    installments: z.number().int().min(1).max(12).default(1),
    validUntil: z.coerce.date(),
    notes: z.string().trim().max(1000).optional(),
  });

  router.post('/quotes/preview', (req, res) => {
    const body = quoteSchema.omit({ clientId: true, validUntil: true, notes: true }).parse(req.body);
    res.json(calculatePremium(body));
  });

  router.get(
    '/quotes',
    asyncHandler(async (req, res) => {
      const { page, pageSize, skip, take } = parsePagination(req);
      const status = z
        .enum(['DRAFT', 'SENT', 'APPROVED', 'REJECTED', 'EXPIRED', 'CONVERTED'])
        .optional()
        .parse(req.query.status);
      const where = status ? { status } : {};
      const [items, total] = await Promise.all([
        db.quote.findMany({
          where,
          include: { client: { select: { id: true, name: true } } },
          orderBy: { createdAt: 'desc' },
          skip,
          take,
        }),
        db.quote.count({ where }),
      ]);
      res.json(pageResponse(items, total, page, pageSize));
    }),
  );

  router.post(
    '/quotes',
    requireWrite,
    asyncHandler(async (req, res) => {
      const body = quoteSchema.parse(req.body);
      const client = await db.client.findUnique({ where: { id: body.clientId } });
      if (!client) throw new BusinessError('Cliente não encontrado', 404, 'NOT_FOUND');
      // Prêmio sempre calculado no servidor — o cliente nunca envia o valor.
      const { premium } = calculatePremium(body);
      const quote = await db.quote.create({
        data: { ...body, premium, createdById: req.user!.id },
        include: { client: { select: { id: true, name: true } } },
      });
      res.status(201).json(quote);
    }),
  );

  router.patch(
    '/quotes/:id/status',
    requireWrite,
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          status: z.enum(['SENT', 'APPROVED', 'REJECTED', 'EXPIRED']),
          version: z.number().int().min(1),
        })
        .parse(req.body);
      const quote = await db.quote.findUnique({ where: { id: String(req.params.id) } });
      if (!quote) throw new BusinessError('Cotação não encontrada', 404, 'NOT_FOUND');
      assertQuoteTransition(quote.status, body.status);
      // Controle otimista: só atualiza se ninguém mexeu desde a leitura.
      const updated = await db.quote.updateMany({
        where: { id: quote.id, version: body.version },
        data: { status: body.status, version: { increment: 1 } },
      });
      if (updated.count === 0) {
        throw new BusinessError('Cotação alterada por outra pessoa; recarregue e tente de novo', 409, 'VERSION_CONFLICT');
      }
      res.json(await db.quote.findUnique({ where: { id: quote.id } }));
    }),
  );

  /** Converte cotação aprovada em apólice, numa transação (tudo ou nada). */
  router.post(
    '/quotes/:id/convert',
    requireWrite,
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          policyNumber: z.string().trim().min(3).max(60),
          insurer: z.string().trim().min(2).max(120),
          startDate: z.coerce.date(),
          endDate: z.coerce.date(),
        })
        .refine((b) => b.endDate > b.startDate, 'endDate deve ser posterior a startDate')
        .parse(req.body);

      const policy = await db.$transaction(async (tx) => {
        const quote = await tx.quote.findUnique({ where: { id: String(req.params.id) } });
        if (!quote) throw new BusinessError('Cotação não encontrada', 404, 'NOT_FOUND');
        assertQuoteTransition(quote.status, 'CONVERTED');
        const created = await tx.policy.create({
          data: {
            clientId: quote.clientId,
            quoteId: quote.id,
            policyNumber: body.policyNumber,
            insurer: body.insurer,
            productType: quote.productType,
            coverageAmount: quote.coverageAmount,
            premium: quote.premium,
            startDate: body.startDate,
            endDate: body.endDate,
            status: derivePolicyStatus('ACTIVE', body.endDate, new Date()),
          },
        });
        await tx.quote.update({
          where: { id: quote.id },
          data: { status: 'CONVERTED', version: { increment: 1 } },
        });
        return created;
      });
      res.status(201).json(policy);
    }),
  );

  // ---------- Apólices ----------
  router.get(
    '/policies',
    asyncHandler(async (req, res) => {
      const { page, pageSize, search, skip, take } = parsePagination(req);
      const status = z
        .enum(['ACTIVE', 'EXPIRING', 'EXPIRED', 'RENEWED', 'CANCELLED'])
        .optional()
        .parse(req.query.status);
      const where = {
        ...(status ? { status } : {}),
        ...(search
          ? {
              OR: [
                { policyNumber: { contains: search, mode: 'insensitive' as const } },
                { client: { name: { contains: search, mode: 'insensitive' as const } } },
              ],
            }
          : {}),
      };
      const [items, total] = await Promise.all([
        db.policy.findMany({
          where,
          include: { client: { select: { id: true, name: true } } },
          orderBy: { endDate: 'asc' },
          skip,
          take,
        }),
        db.policy.count({ where }),
      ]);
      res.json(pageResponse(items, total, page, pageSize));
    }),
  );

  router.post(
    '/policies/:id/renew',
    requireWrite,
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          policyNumber: z.string().trim().min(3).max(60),
          premium: z.number().positive().max(10_000_000),
          startDate: z.coerce.date(),
          endDate: z.coerce.date(),
          version: z.number().int().min(1),
        })
        .refine((b) => b.endDate > b.startDate, 'endDate deve ser posterior a startDate')
        .parse(req.body);

      const renewed = await db.$transaction(async (tx) => {
        const current = await tx.policy.findUnique({ where: { id: String(req.params.id) } });
        if (!current) throw new BusinessError('Apólice não encontrada', 404, 'NOT_FOUND');
        if (current.status === 'CANCELLED' || current.status === 'RENEWED') {
          throw new BusinessError(`Apólice ${current.status} não pode ser renovada`, 422, 'INVALID_TRANSITION');
        }
        // Marca a antiga como RENEWED só se a versão conferir (anti-dupla-renovação).
        const marked = await tx.policy.updateMany({
          where: { id: current.id, version: body.version, status: { in: ['ACTIVE', 'EXPIRING', 'EXPIRED'] } },
          data: { status: 'RENEWED', version: { increment: 1 } },
        });
        if (marked.count === 0) {
          throw new BusinessError('Apólice alterada ou já renovada; recarregue e tente de novo', 409, 'VERSION_CONFLICT');
        }
        return tx.policy.create({
          data: {
            clientId: current.clientId,
            policyNumber: body.policyNumber,
            insurer: current.insurer,
            productType: current.productType,
            coverageAmount: current.coverageAmount,
            premium: body.premium,
            startDate: body.startDate,
            endDate: body.endDate,
            renewedFromId: current.id,
            status: derivePolicyStatus('ACTIVE', body.endDate, new Date()),
          },
        });
      });
      res.status(201).json(renewed);
    }),
  );

  // ---------- Alertas de renovação ----------
  router.get(
    '/alerts',
    asyncHandler(async (req, res) => {
      const { page, pageSize, skip, take } = parsePagination(req);
      const status = z.enum(['PENDING', 'SENT', 'DONE', 'FAILED']).optional().parse(req.query.status);
      const where = status ? { status } : {};
      const [items, total] = await Promise.all([
        db.renewalAlert.findMany({
          where,
          include: {
            policy: {
              select: {
                id: true,
                policyNumber: true,
                endDate: true,
                client: { select: { name: true } },
              },
            },
          },
          orderBy: { dueDate: 'asc' },
          skip,
          take,
        }),
        db.renewalAlert.count({ where }),
      ]);
      res.json(pageResponse(items, total, page, pageSize));
    }),
  );

  router.patch(
    '/alerts/:id/done',
    requireWrite,
    asyncHandler(async (req, res) => {
      const alert = await db.renewalAlert.update({
        where: { id: String(req.params.id) },
        data: { status: 'DONE' },
      });
      res.json(alert);
    }),
  );

  /** Dispara a varredura de renovações na fila (idempotente por dia). */
  router.post(
    '/alerts/scan',
    requireWrite,
    asyncHandler(async (_req, res) => {
      const day = new Date().toISOString().slice(0, 10);
      const key = `renewal-scan:${day}`;
      await producer.enqueueRenewalScan(key);
      res.status(202).json({ queued: true, idempotencyKey: key });
    }),
  );

  // ---------- Relatórios em lote ----------
  router.get(
    '/reports',
    asyncHandler(async (req, res) => {
      const { page, pageSize, skip, take } = parsePagination(req);
      const [items, total] = await Promise.all([
        db.reportRun.findMany({ orderBy: { createdAt: 'desc' }, skip, take }),
        db.reportRun.count(),
      ]);
      res.json(pageResponse(items, total, page, pageSize));
    }),
  );

  router.post(
    '/reports',
    requireWrite,
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          type: z.enum(['RENEWALS_NEXT_DAYS', 'PORTFOLIO_SUMMARY']),
          days: z.number().int().min(1).max(365).default(30),
          // O cliente gera a chave: repetir a requisição não duplica o relatório.
          idempotencyKey: z.string().trim().min(8).max(120),
        })
        .parse(req.body);

      const existing = await db.reportRun.findUnique({
        where: { idempotencyKey: body.idempotencyKey },
      });
      if (existing) return res.status(200).json(existing);

      const run = await db.reportRun.create({
        data: {
          type: body.type,
          params: { days: body.days },
          idempotencyKey: body.idempotencyKey,
          createdById: req.user!.id,
        },
      });
      await producer.enqueueReport(run.id, `report:${run.id}`);
      return res.status(202).json(run);
    }),
  );

  router.get(
    '/reports/:id',
    asyncHandler(async (req, res) => {
      const run = await db.reportRun.findUnique({ where: { id: String(req.params.id) } });
      if (!run) throw new BusinessError('Relatório não encontrado', 404, 'NOT_FOUND');
      res.json(run);
    }),
  );

  // ---------- DLQ (somente admin) ----------
  router.get(
    '/jobs/failed',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const { page, pageSize, skip, take } = parsePagination(req);
      const [items, total] = await Promise.all([
        db.failedJob.findMany({ orderBy: { createdAt: 'desc' }, skip, take }),
        db.failedJob.count(),
      ]);
      res.json(pageResponse(items, total, page, pageSize));
    }),
  );

  return router;
}
