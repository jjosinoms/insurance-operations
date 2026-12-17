import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { RecordingProducer } from '../src/queue/producer';
import { createUsers, db, resetDatabase } from './helpers';

const producer = new RecordingProducer();
const app = createApp(db, producer);

let brokerToken = '';
let viewerToken = '';
let clientId = '';
let quoteId = '';
let quoteVersion = 1;

beforeAll(async () => {
  await resetDatabase();
  await createUsers();
});

afterAll(async () => {
  await resetDatabase();
  await db.$disconnect();
});

describe('autenticação e autorização', () => {
  it('rejeita login inválido e aceita credenciais corretas', async () => {
    const wrong = await request(app)
      .post('/api/auth/login')
      .send({ email: 'corretor@teste.local', password: 'errada' });
    expect(wrong.status).toBe(401);

    const ok = await request(app)
      .post('/api/auth/login')
      .send({ email: 'corretor@teste.local', password: 'senha-de-teste-123' });
    expect(ok.status).toBe(200);
    brokerToken = ok.body.token;

    const viewer = await request(app)
      .post('/api/auth/login')
      .send({ email: 'viewer@teste.local', password: 'senha-de-teste-123' });
    viewerToken = viewer.body.token;
  });

  it('exige token e bloqueia escrita para VIEWER', async () => {
    expect((await request(app).get('/api/clients')).status).toBe(401);
    const res = await request(app)
      .post('/api/clients')
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({ name: 'Sem Permissão', document: '52998224725', email: 'x@exemplo.com' });
    expect(res.status).toBe(403);
  });
});

describe('clientes e cotações', () => {
  it('cria cliente validando documento e prevenindo duplicidade', async () => {
    const invalid = await request(app)
      .post('/api/clients')
      .set('Authorization', `Bearer ${brokerToken}`)
      .send({ name: 'Doc Inválido', document: '52998224726', email: 'x@exemplo.com' });
    expect(invalid.status).toBe(400);

    const created = await request(app)
      .post('/api/clients')
      .set('Authorization', `Bearer ${brokerToken}`)
      .send({ name: 'Mariana Costa', document: '529.982.247-25', email: 'mariana@exemplo.com' });
    expect(created.status).toBe(201);
    expect(created.body.document).toBe('52998224725');
    clientId = created.body.id;

    const duplicate = await request(app)
      .post('/api/clients')
      .set('Authorization', `Bearer ${brokerToken}`)
      .send({ name: 'Outra Mariana', document: '52998224725', email: 'outra@exemplo.com' });
    expect(duplicate.status).toBe(409);
  });

  it('calcula o prêmio no servidor ao criar cotação', async () => {
    const res = await request(app)
      .post('/api/quotes')
      .set('Authorization', `Bearer ${brokerToken}`)
      .send({
        clientId,
        productType: 'AUTO',
        coverageAmount: 100000,
        riskScore: 5,
        installments: 1,
        validUntil: new Date(Date.now() + 15 * 86400000).toISOString(),
        premium: 1, // deve ser ignorado pelo servidor
      });
    expect(res.status).toBe(201);
    expect(Number(res.body.premium)).toBe(4500);
    quoteId = res.body.id;
    quoteVersion = res.body.version;
  });

  it('impede transição inválida e conflito de versão otimista', async () => {
    const invalid = await request(app)
      .patch(`/api/quotes/${quoteId}/status`)
      .set('Authorization', `Bearer ${brokerToken}`)
      .send({ status: 'APPROVED', version: quoteVersion });
    expect(invalid.status).toBe(422);

    const sent = await request(app)
      .patch(`/api/quotes/${quoteId}/status`)
      .set('Authorization', `Bearer ${brokerToken}`)
      .send({ status: 'SENT', version: quoteVersion });
    expect(sent.status).toBe(200);
    quoteVersion = sent.body.version;

    const conflict = await request(app)
      .patch(`/api/quotes/${quoteId}/status`)
      .set('Authorization', `Bearer ${brokerToken}`)
      .send({ status: 'APPROVED', version: quoteVersion - 1 });
    expect(conflict.status).toBe(409);
  });
});

describe('conversão e renovação transacionais', () => {
  it('converte cotação aprovada em apólice uma única vez', async () => {
    const approved = await request(app)
      .patch(`/api/quotes/${quoteId}/status`)
      .set('Authorization', `Bearer ${brokerToken}`)
      .send({ status: 'APPROVED', version: quoteVersion });
    expect(approved.status).toBe(200);

    const payload = {
      policyNumber: 'POL-TESTE-001',
      insurer: 'Seguradora Horizonte',
      startDate: new Date().toISOString(),
      endDate: new Date(Date.now() + 365 * 86400000).toISOString(),
    };
    const converted = await request(app)
      .post(`/api/quotes/${quoteId}/convert`)
      .set('Authorization', `Bearer ${brokerToken}`)
      .send(payload);
    expect(converted.status).toBe(201);

    const again = await request(app)
      .post(`/api/quotes/${quoteId}/convert`)
      .set('Authorization', `Bearer ${brokerToken}`)
      .send({ ...payload, policyNumber: 'POL-TESTE-002' });
    expect(again.status).toBe(422);
    expect(await db.policy.count()).toBe(1);
  });

  it('renova apólice marcando a antiga e bloqueando dupla renovação', async () => {
    const policy = await db.policy.findFirstOrThrow();
    const payload = {
      policyNumber: 'POL-TESTE-001-R',
      premium: 4700,
      startDate: new Date(Date.now() + 365 * 86400000).toISOString(),
      endDate: new Date(Date.now() + 730 * 86400000).toISOString(),
      version: policy.version,
    };
    const renewed = await request(app)
      .post(`/api/policies/${policy.id}/renew`)
      .set('Authorization', `Bearer ${brokerToken}`)
      .send(payload);
    expect(renewed.status).toBe(201);
    expect(renewed.body.renewedFromId).toBe(policy.id);

    const again = await request(app)
      .post(`/api/policies/${policy.id}/renew`)
      .set('Authorization', `Bearer ${brokerToken}`)
      .send({ ...payload, policyNumber: 'POL-TESTE-001-R2' });
    expect(again.status).toBe(422);
  });
});

describe('relatórios idempotentes', () => {
  it('repetir a mesma chave não duplica relatório nem job', async () => {
    const payload = { type: 'RENEWALS_NEXT_DAYS', days: 30, idempotencyKey: 'report-test-key-1' };
    const first = await request(app)
      .post('/api/reports')
      .set('Authorization', `Bearer ${brokerToken}`)
      .send(payload);
    expect(first.status).toBe(202);

    const second = await request(app)
      .post('/api/reports')
      .set('Authorization', `Bearer ${brokerToken}`)
      .send(payload);
    expect(second.status).toBe(200);
    expect(second.body.id).toBe(first.body.id);
    expect(producer.reports).toHaveLength(1);
  });
});
