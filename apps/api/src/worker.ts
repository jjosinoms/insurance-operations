import { Queue, Worker, type Job } from 'bullmq';
import IORedis from 'ioredis';
import { config } from './config';
import { prisma } from './db';
import { QUEUES } from './queue/producer';
import { processRenewalScan, processReport } from './queue/processors';

/**
 * Worker do motor assíncrono.
 * - Fila renewal-alerts: varredura diária de renovações + envio de alertas.
 * - Fila batch-reports: geração de relatórios em lote.
 * - Jobs que esgotam as retentativas vão para a fila dead-letter
 *   e são persistidos em FailedJob para inspeção manual.
 */
const connection = new IORedis(config.redisUrl, { maxRetriesPerRequest: null });
const deadLetter = new Queue(QUEUES.deadLetter, { connection });

async function moveToDeadLetter(queueName: string, job: Job, error: Error) {
  const idempotencyKey =
    (job.data as { idempotencyKey?: string })?.idempotencyKey ?? `${queueName}:${job.id}`;
  await deadLetter.add('failed-job', {
    queue: queueName,
    jobName: job.name,
    payload: job.data,
    error: error.message,
    attempts: job.attemptsMade,
    idempotencyKey,
  });
  await prisma.failedJob.upsert({
    where: { idempotencyKey },
    update: { error: error.message, attempts: job.attemptsMade },
    create: {
      queue: queueName,
      jobName: job.name,
      payload: job.data as object,
      error: error.message,
      attempts: job.attemptsMade,
      idempotencyKey,
    },
  });
}

function watchFailures(worker: Worker, queueName: string) {
  worker.on('failed', (job, error) => {
    if (!job) return;
    const maxAttempts = job.opts.attempts ?? 1;
    console.error(
      `[worker:${queueName}] job ${job.id} falhou (tentativa ${job.attemptsMade}/${maxAttempts}): ${error.message}`,
    );
    if (job.attemptsMade >= maxAttempts) {
      void moveToDeadLetter(queueName, job, error).catch((err) =>
        console.error('[worker] falha ao mover para DLQ:', err),
      );
    }
  });
  worker.on('completed', (job) => {
    console.log(`[worker:${queueName}] job ${job.id} concluído`);
  });
}

const renewalsWorker = new Worker(
  QUEUES.renewals,
  async (job) => {
    if (job.name === 'scan-renewals') {
      return processRenewalScan(prisma, { idempotencyKey: job.data.idempotencyKey });
    }
    throw new Error(`Job desconhecido: ${job.name}`);
  },
  { connection, concurrency: 2 },
);

const reportsWorker = new Worker(
  QUEUES.reports,
  async (job) => {
    if (job.name === 'generate-report') {
      const result = await processReport(prisma, job.data.reportRunId);
      if (result.status === 'FAILED') {
        throw new Error('Relatório falhou em todos os itens');
      }
      return result;
    }
    throw new Error(`Job desconhecido: ${job.name}`);
  },
  { connection, concurrency: 2 },
);

watchFailures(renewalsWorker, QUEUES.renewals);
watchFailures(reportsWorker, QUEUES.reports);

console.log('[worker] aguardando jobs nas filas renewal-alerts e batch-reports');

async function shutdown(signal: string) {
  console.log(`[worker] ${signal} recebido, encerrando...`);
  await renewalsWorker.close();
  await reportsWorker.close();
  await deadLetter.close();
  connection.disconnect();
  await prisma.$disconnect();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
