import type { Prisma, PrismaClient } from '@prisma/client';
import {
  alertIdempotencyKey,
  derivePolicyStatus,
  dueMilestones,
  RENEWAL_WINDOW_DAYS,
} from '../domain/renewal';
import { logSender, type AlertSender } from './sender';

export interface RenewalScanResult {
  policiesChecked: number;
  alertsCreated: number;
  alertsSent: number;
  alertsFailed: number;
  skippedAsDuplicate: boolean;
}

/**
 * Varredura de renovações:
 * 1. Atualiza status das apólices conforme a data (ACTIVE/EXPIRING/EXPIRED).
 * 2. Cria alertas nos marcos de 30/15/7/1 dias (idempotente por chave única).
 * 3. Envia alertas pendentes; falha em um não bloqueia os demais,
 *    mas faz o job falhar para ser retentado com backoff — os já
 *    enviados não são reenviados porque saem do status PENDING.
 */
export async function processRenewalScan(
  db: PrismaClient,
  options: { idempotencyKey: string; now?: Date; sender?: AlertSender },
): Promise<RenewalScanResult> {
  const now = options.now ?? new Date();
  const sender = options.sender ?? logSender;

  // Idempotência do job inteiro: a mesma chave nunca processa duas vezes.
  const already = await db.processedJob.findUnique({ where: { key: options.idempotencyKey } });
  if (already) {
    return { policiesChecked: 0, alertsCreated: 0, alertsSent: 0, alertsFailed: 0, skippedAsDuplicate: true };
  }

  const horizon = new Date(now.getTime() + RENEWAL_WINDOW_DAYS * 24 * 60 * 60 * 1000);
  const policies = await db.policy.findMany({
    where: {
      status: { in: ['ACTIVE', 'EXPIRING'] },
      endDate: { lte: horizon },
    },
    include: { client: { select: { name: true } } },
    orderBy: { endDate: 'asc' },
  });

  let alertsCreated = 0;
  for (const policy of policies) {
    const derived = derivePolicyStatus(policy.status, policy.endDate, now);
    if (derived !== policy.status) {
      await db.policy.update({ where: { id: policy.id }, data: { status: derived } });
    }
    if (derived === 'EXPIRED') continue;
    for (const milestone of dueMilestones(policy.endDate, now)) {
      const key = alertIdempotencyKey(policy.id, milestone);
      const existing = await db.renewalAlert.findUnique({ where: { idempotencyKey: key } });
      if (!existing) {
        await db.renewalAlert.create({
          data: { policyId: policy.id, dueDate: policy.endDate, idempotencyKey: key },
        });
        alertsCreated++;
      }
    }
  }

  const pending = await db.renewalAlert.findMany({
    where: { status: 'PENDING' },
    include: { policy: { include: { client: { select: { name: true } } } } },
    orderBy: { dueDate: 'asc' },
    take: 500,
  });

  let alertsSent = 0;
  let alertsFailed = 0;
  for (const alert of pending) {
    try {
      await sender.send({
        id: alert.id,
        policyId: alert.policyId,
        channel: alert.channel,
        clientName: alert.policy.client.name,
      });
      await db.renewalAlert.update({
        where: { id: alert.id },
        data: { status: 'SENT', sentAt: now, attempts: { increment: 1 }, lastError: null },
      });
      alertsSent++;
    } catch (err) {
      alertsFailed++;
      await db.renewalAlert.update({
        where: { id: alert.id },
        data: {
          attempts: { increment: 1 },
          lastError: err instanceof Error ? err.message : String(err),
        },
      });
    }
  }

  if (alertsFailed > 0) {
    // Não marca como processado: a retentativa do BullMQ tenta de novo
    // apenas os alertas que continuam PENDING.
    throw new Error(`${alertsFailed} alerta(s) falharam no envio e serão retentados`);
  }

  await db.processedJob.create({
    data: { key: options.idempotencyKey, queue: 'renewal-alerts', jobName: 'scan-renewals' },
  });

  return {
    policiesChecked: policies.length,
    alertsCreated,
    alertsSent,
    alertsFailed,
    skippedAsDuplicate: false,
  };
}

export interface ReportResult {
  status: 'COMPLETED' | 'PARTIAL' | 'FAILED' | 'SKIPPED';
  totalItems: number;
  processedItems: number;
  failedItems: number;
}

/**
 * Relatório em lote (renovações dos próximos N dias ou resumo da carteira).
 * Processa item a item registrando progresso; falhas individuais geram
 * status PARTIAL em vez de derrubar o relatório inteiro.
 */
export async function processReport(
  db: PrismaClient,
  reportRunId: string,
  options: {
    now?: Date;
    /** Gancho de teste para simular falha em itens específicos. */
    itemHook?: (policyId: string) => void;
  } = {},
): Promise<ReportResult> {
  const now = options.now ?? new Date();
  const run = await db.reportRun.findUnique({ where: { id: reportRunId } });
  if (!run) throw new Error(`ReportRun ${reportRunId} não encontrado`);
  if (run.status === 'COMPLETED' || run.status === 'PARTIAL') {
    return {
      status: 'SKIPPED',
      totalItems: run.totalItems,
      processedItems: run.processedItems,
      failedItems: run.failedItems,
    };
  }

  // Transição atômica QUEUED/FAILED -> RUNNING evita dois workers no mesmo relatório.
  const claimed = await db.reportRun.updateMany({
    where: { id: reportRunId, status: { in: ['QUEUED', 'FAILED'] } },
    data: { status: 'RUNNING', lastError: null },
  });
  if (claimed.count === 0) {
    return { status: 'SKIPPED', totalItems: run.totalItems, processedItems: run.processedItems, failedItems: run.failedItems };
  }

  const params = (run.params ?? {}) as { days?: number };
  const days = typeof params.days === 'number' ? params.days : 30;
  const horizon = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);

  const policies = await db.policy.findMany({
    where:
      run.type === 'PORTFOLIO_SUMMARY'
        ? { status: { in: ['ACTIVE', 'EXPIRING'] } }
        : { status: { in: ['ACTIVE', 'EXPIRING'] }, endDate: { gte: now, lte: horizon } },
    include: { client: { select: { name: true } } },
    orderBy: { endDate: 'asc' },
  });

  await db.reportRun.update({
    where: { id: reportRunId },
    data: { totalItems: policies.length, processedItems: 0, failedItems: 0 },
  });

  const rows: Array<Record<string, unknown>> = [];
  let processed = 0;
  let failed = 0;
  for (const policy of policies) {
    try {
      options.itemHook?.(policy.id);
      rows.push({
        policyNumber: policy.policyNumber,
        client: policy.client.name,
        insurer: policy.insurer,
        productType: policy.productType,
        premium: Number(policy.premium),
        endDate: policy.endDate.toISOString(),
        status: policy.status,
      });
      processed++;
    } catch {
      failed++;
    }
    // Progresso rastreável durante o processamento.
    await db.reportRun.update({
      where: { id: reportRunId },
      data: { processedItems: processed, failedItems: failed },
    });
  }

  const status = failed === 0 ? 'COMPLETED' : processed > 0 ? 'PARTIAL' : 'FAILED';
  await db.reportRun.update({
    where: { id: reportRunId },
    data: {
      status,
      result: { generatedAt: now.toISOString(), days, rows } as Prisma.InputJsonValue,
      finishedAt: now,
      lastError: failed > 0 ? `${failed} item(ns) falharam durante a geração` : null,
    },
  });

  return { status, totalItems: policies.length, processedItems: processed, failedItems: failed };
}
