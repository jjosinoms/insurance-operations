import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

export const db = new PrismaClient();

export async function resetDatabase() {
  await db.failedJob.deleteMany();
  await db.processedJob.deleteMany();
  await db.renewalAlert.deleteMany();
  await db.reportRun.deleteMany();
  await db.policy.deleteMany();
  await db.quote.deleteMany();
  await db.client.deleteMany();
  await db.user.deleteMany();
}

export async function createUsers() {
  const passwordHash = await bcrypt.hash('senha-de-teste-123', 4);
  const admin = await db.user.create({
    data: { name: 'Admin Teste', email: 'admin@teste.local', passwordHash, role: 'ADMIN' },
  });
  const broker = await db.user.create({
    data: { name: 'Corretor Teste', email: 'corretor@teste.local', passwordHash, role: 'BROKER' },
  });
  const viewer = await db.user.create({
    data: { name: 'Viewer Teste', email: 'viewer@teste.local', passwordHash, role: 'VIEWER' },
  });
  return { admin, broker, viewer };
}
