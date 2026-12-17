/**
 * Seed de desenvolvimento com dados fictícios realistas.
 * Nenhum dado real de cliente é usado. Senhas vêm de variáveis de
 * ambiente (ver .env.example) e só servem para rodar localmente.
 */
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { calculatePremium, type ProductType } from '../src/domain/premium';
import { derivePolicyStatus } from '../src/domain/renewal';

const prisma = new PrismaClient();

/** Gera CPF válido a partir de uma base de 9 dígitos (só para seed fictício). */
function cpfFromBase(base: string): string {
  const digits = base.split('').map(Number);
  const check = (len: number) => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += digits[i] * (len + 1 - i);
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  digits.push(check(9));
  digits.push(check(10));
  return digits.join('');
}

const DAY = 24 * 60 * 60 * 1000;
const daysFromNow = (days: number) => new Date(Date.now() + days * DAY);

async function main() {
  const adminEmail = process.env.SEED_ADMIN_EMAIL ?? 'admin@demo.local';
  const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? 'demo-admin-123';
  const brokerEmail = process.env.SEED_BROKER_EMAIL ?? 'corretor@demo.local';
  const brokerPassword = process.env.SEED_BROKER_PASSWORD ?? 'demo-broker-123';

  const admin = await prisma.user.upsert({
    where: { email: adminEmail },
    update: {},
    create: {
      name: 'Admin Demo',
      email: adminEmail,
      passwordHash: await bcrypt.hash(adminPassword, 10),
      role: 'ADMIN',
    },
  });
  const broker = await prisma.user.upsert({
    where: { email: brokerEmail },
    update: {},
    create: {
      name: 'Corretor Demo',
      email: brokerEmail,
      passwordHash: await bcrypt.hash(brokerPassword, 10),
      role: 'BROKER',
    },
  });

  const clientData = [
    { name: 'Mariana Costa', base: '529982247', email: 'mariana@exemplo.com', city: 'Rio de Janeiro', state: 'RJ' },
    { name: 'Carlos Eduardo Lima', base: '111444777', email: 'carlos@exemplo.com', city: 'Niterói', state: 'RJ' },
    { name: 'Fernanda Rocha', base: '390533447', email: 'fernanda@exemplo.com', city: 'São Paulo', state: 'SP' },
    { name: 'Roberto Almeida', base: '714287938', email: 'roberto@exemplo.com', city: 'Belo Horizonte', state: 'MG' },
    { name: 'Juliana Martins', base: '286255878', email: 'juliana@exemplo.com', city: 'Curitiba', state: 'PR' },
    { name: 'Padaria Trigo Real LTDA', base: null, email: 'contato@trigoreal.exemplo.com', city: 'Rio de Janeiro', state: 'RJ' },
  ];

  const clients = [];
  for (const c of clientData) {
    const document = c.base ? cpfFromBase(c.base) : '11222333000181';
    clients.push(
      await prisma.client.upsert({
        where: { document },
        update: {},
        create: {
          name: c.name,
          document,
          email: c.email,
          phone: '(21) 90000-0000',
          city: c.city,
          state: c.state,
        },
      }),
    );
  }

  // Apólices com vencimentos espalhados para exercitar a janela de renovação.
  const policySpecs: Array<{
    client: number;
    product: ProductType;
    coverage: number;
    risk: number;
    endsInDays: number;
    insurer: string;
  }> = [
    { client: 0, product: 'AUTO', coverage: 90000, risk: 4, endsInDays: 5, insurer: 'Seguradora Horizonte' },
    { client: 1, product: 'HOME', coverage: 450000, risk: 3, endsInDays: 14, insurer: 'Seguradora Horizonte' },
    { client: 2, product: 'AUTO', coverage: 120000, risk: 6, endsInDays: 29, insurer: 'Porto Exemplo' },
    { client: 3, product: 'LIFE', coverage: 300000, risk: 5, endsInDays: 60, insurer: 'Vida Exemplo' },
    { client: 4, product: 'HEALTH', coverage: 50000, risk: 5, endsInDays: 120, insurer: 'Saúde Exemplo' },
    { client: 5, product: 'BUSINESS', coverage: 800000, risk: 4, endsInDays: 9, insurer: 'Seguradora Horizonte' },
    { client: 0, product: 'HOME', coverage: 600000, risk: 2, endsInDays: 200, insurer: 'Porto Exemplo' },
    { client: 2, product: 'AUTO', coverage: 70000, risk: 7, endsInDays: -10, insurer: 'Porto Exemplo' },
  ];

  for (const [index, spec] of policySpecs.entries()) {
    const policyNumber = `POL-2026-${String(index + 1).padStart(4, '0')}`;
    const { premium } = calculatePremium({
      productType: spec.product,
      coverageAmount: spec.coverage,
      riskScore: spec.risk,
      installments: 10,
    });
    const endDate = daysFromNow(spec.endsInDays);
    await prisma.policy.upsert({
      where: { policyNumber },
      update: {},
      create: {
        clientId: clients[spec.client].id,
        policyNumber,
        insurer: spec.insurer,
        productType: spec.product,
        coverageAmount: spec.coverage,
        premium,
        startDate: daysFromNow(spec.endsInDays - 365),
        endDate,
        status: derivePolicyStatus('ACTIVE', endDate, new Date()),
      },
    });
  }

  // Cotações em estados diferentes do funil.
  const quoteSpecs = [
    { client: 1, product: 'AUTO' as ProductType, coverage: 85000, risk: 5, status: 'DRAFT' as const },
    { client: 3, product: 'HOME' as ProductType, coverage: 520000, risk: 3, status: 'SENT' as const },
    { client: 4, product: 'LIFE' as ProductType, coverage: 250000, risk: 4, status: 'APPROVED' as const },
    { client: 5, product: 'BUSINESS' as ProductType, coverage: 1000000, risk: 6, status: 'SENT' as const },
  ];
  const existingQuotes = await prisma.quote.count();
  if (existingQuotes === 0) {
    for (const spec of quoteSpecs) {
      const { premium } = calculatePremium({
        productType: spec.product,
        coverageAmount: spec.coverage,
        riskScore: spec.risk,
        installments: 12,
      });
      await prisma.quote.create({
        data: {
          clientId: clients[spec.client].id,
          createdById: broker.id,
          productType: spec.product,
          coverageAmount: spec.coverage,
          riskScore: spec.risk,
          installments: 12,
          premium,
          status: spec.status,
          validUntil: daysFromNow(15),
        },
      });
    }
  }

  console.log(`[seed] admin=${admin.email} corretor=${broker.email} clientes=${clients.length}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
