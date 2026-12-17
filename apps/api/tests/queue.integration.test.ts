import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { processRenewalScan, processReport } from '../src/queue/processors';
import type { AlertSender } from '../src/queue/sender';
import { createUsers, db, resetDatabase } from './helpers';

const DAY = 86400000;
const now = new Date('2026-12-17T12:00:00Z');

beforeAll(async () => {
  await resetDatabase();
  const { broker } = await createUsers();
  const client = await db.client.create({
    data: { name: 'Cliente Fila', document: '52998224725', email: 'fila@exemplo.com' },
  });
  // Vence em 6 dias: marcos 30/15/7 devidos.
  await db.policy.create({
    data: {
      clientId: client.id,
      policyNumber: 'POL-FILA-001',
      insurer: 'Seguradora Horizonte',
      productType: 'AUTO',
      coverageAmount: 90000,
      premium: 4000,
      startDate: new Date(now.getTime() - 359 * DAY),
      endDate: new Date(now.getTime() + 6 * DAY),
      status: 'ACTIVE',
    },
  });
  // Vence em 20 dias: marco 30 devido.
  await db.policy.create({
    data: {
      clientId: client.id,
      policyNumber: 'POL-FILA-002',
      insurer: 'Seguradora Horizonte',
      productType: 'HOME',
      coverageAmount: 400000,
      premium: 3200,
      startDate: new Date(now.getTime() - 345 * DAY),
      endDate: new Date(now.getTime() + 20 * DAY),
      status: 'ACTIVE',
    },
  });
  await db.reportRun.create({
    data: {
      type: 'RENEWALS_NEXT_DAYS',
      params: { days: 30 },
      idempotencyKey: 'queue-report-1',
      createdById: broker.id,
    },
  });
});

afterAll(async () => {
  await resetDatabase();
  await db.$disconnect();
});

describe('motor de alertas de renovação', () => {
  it('cria alertas nos marcos e envia uma única vez (idempotência)', async () => {
    const sent: string[] = [];
    const sender: AlertSender = {
      async send(alert) {
        sent.push(alert.id);
      },
    };

    const first = await processRenewalScan(db, { idempotencyKey: 'scan-test-1', now, sender });
    expect(first.policiesChecked).toBe(2);
    expect(first.alertsCreated).toBe(4); // 3 + 1 marcos
    expect(first.alertsSent).toBe(4);
    expect(sent).toHaveLength(4);

    // Mesmo job de novo: ignorado pela chave de idempotência.
    const duplicate = await processRenewalScan(db, { idempotencyKey: 'scan-test-1', now, sender });
    expect(duplicate.skippedAsDuplicate).toBe(true);
    expect(sent).toHaveLength(4);

    // Nova varredura no dia seguinte: nenhum alerta duplicado nem reenviado.
    const nextDay = await processRenewalScan(db, {
      idempotencyKey: 'scan-test-2',
      now: new Date(now.getTime() + DAY),
      sender,
    });
    expect(nextDay.alertsCreated).toBe(0);
    expect(nextDay.alertsSent).toBe(0);
    expect(await db.renewalAlert.count()).toBe(4);
  });

  it('falha parcial: retentativa envia só os pendentes, sem duplicar', async () => {
    await db.renewalAlert.updateMany({ data: { status: 'PENDING', sentAt: null } });
    await db.processedJob.deleteMany();

    let calls = 0;
    const flaky: AlertSender = {
      async send() {
        calls++;
        if (calls === 2) throw new Error('provedor indisponível (simulado)');
      },
    };

    await expect(
      processRenewalScan(db, { idempotencyKey: 'scan-test-3', now, sender: flaky }),
    ).rejects.toThrow(/retentados/);
    expect(await db.renewalAlert.count({ where: { status: 'SENT' } })).toBe(3);
    expect(await db.renewalAlert.count({ where: { status: 'PENDING' } })).toBe(1);

    const sentOnRetry: string[] = [];
    const healthy: AlertSender = {
      async send(alert) {
        sentOnRetry.push(alert.id);
      },
    };
    const retry = await processRenewalScan(db, { idempotencyKey: 'scan-test-3', now, sender: healthy });
    expect(retry.alertsSent).toBe(1);
    expect(sentOnRetry).toHaveLength(1);
    expect(await db.renewalAlert.count({ where: { status: 'SENT' } })).toBe(4);
  });
});

describe('relatório em lote', () => {
  it('gera relatório com progresso e é idempotente ao repetir', async () => {
    const run = await db.reportRun.findUniqueOrThrow({ where: { idempotencyKey: 'queue-report-1' } });
    const result = await processReport(db, run.id, { now });
    expect(result.status).toBe('COMPLETED');
    expect(result.totalItems).toBe(2);
    expect(result.processedItems).toBe(2);

    const again = await processReport(db, run.id, { now });
    expect(again.status).toBe('SKIPPED');
  });

  it('falha em um item gera PARTIAL sem perder os demais', async () => {
    const broker = await db.user.findUniqueOrThrow({ where: { email: 'corretor@teste.local' } });
    const run = await db.reportRun.create({
      data: {
        type: 'RENEWALS_NEXT_DAYS',
        params: { days: 30 },
        idempotencyKey: 'queue-report-2',
        createdById: broker.id,
      },
    });
    const policies = await db.policy.findMany({ orderBy: { policyNumber: 'asc' } });
    const result = await processReport(db, run.id, {
      now,
      itemHook: (policyId) => {
        if (policyId === policies[0].id) throw new Error('falha simulada no item');
      },
    });
    expect(result.status).toBe('PARTIAL');
    expect(result.processedItems).toBe(1);
    expect(result.failedItems).toBe(1);

    const stored = await db.reportRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(stored.status).toBe('PARTIAL');
    expect((stored.result as { rows: unknown[] }).rows).toHaveLength(1);
  });
});
