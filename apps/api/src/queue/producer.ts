import { Queue } from 'bullmq';
import IORedis from 'ioredis';
import { config } from '../config';

export const QUEUES = {
  renewals: 'renewal-alerts',
  reports: 'batch-reports',
  deadLetter: 'dead-letter',
} as const;

/** Retentativas com backoff exponencial: 1s, 2s, 4s, 8s, 16s (com jitter do BullMQ). */
export const DEFAULT_JOB_OPTIONS = {
  attempts: 5,
  backoff: { type: 'exponential' as const, delay: 1000 },
  removeOnComplete: { count: 1000 },
  removeOnFail: false, // mantém para inspeção; a DLQ persiste no banco
};

export interface JobProducer {
  enqueueRenewalScan(idempotencyKey: string): Promise<void>;
  enqueueReport(reportRunId: string, idempotencyKey: string): Promise<void>;
  close(): Promise<void>;
}

/** Producer real sobre Redis/BullMQ. */
export class BullMqProducer implements JobProducer {
  private readonly connection: IORedis;
  private readonly renewals: Queue;
  private readonly reports: Queue;

  constructor(redisUrl = config.redisUrl) {
    this.connection = new IORedis(redisUrl, { maxRetriesPerRequest: null });
    this.renewals = new Queue(QUEUES.renewals, { connection: this.connection });
    this.reports = new Queue(QUEUES.reports, { connection: this.connection });
  }

  async enqueueRenewalScan(idempotencyKey: string): Promise<void> {
    // jobId determinístico: enfileirar duas vezes com a mesma chave é no-op.
    // (BullMQ não aceita ':' em jobId customizado.)
    await this.renewals.add('scan-renewals', { idempotencyKey }, {
      ...DEFAULT_JOB_OPTIONS,
      jobId: idempotencyKey.replace(/:/g, '-'),
    });
  }

  async enqueueReport(reportRunId: string, idempotencyKey: string): Promise<void> {
    await this.reports.add('generate-report', { reportRunId, idempotencyKey }, {
      ...DEFAULT_JOB_OPTIONS,
      jobId: idempotencyKey.replace(/:/g, '-'),
    });
  }

  async close(): Promise<void> {
    await this.renewals.close();
    await this.reports.close();
    this.connection.disconnect();
  }
}

/** Producer em memória para testes — registra o que seria enfileirado. */
export class RecordingProducer implements JobProducer {
  readonly renewalScans: string[] = [];
  readonly reports: Array<{ reportRunId: string; idempotencyKey: string }> = [];

  async enqueueRenewalScan(idempotencyKey: string): Promise<void> {
    if (!this.renewalScans.includes(idempotencyKey)) this.renewalScans.push(idempotencyKey);
  }

  async enqueueReport(reportRunId: string, idempotencyKey: string): Promise<void> {
    if (!this.reports.some((r) => r.idempotencyKey === idempotencyKey)) {
      this.reports.push({ reportRunId, idempotencyKey });
    }
  }

  async close(): Promise<void> {}
}
