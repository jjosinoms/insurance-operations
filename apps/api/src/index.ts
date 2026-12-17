import { createApp } from './app';
import { config } from './config';
import { prisma } from './db';
import { BullMqProducer } from './queue/producer';

const producer = new BullMqProducer();
const app = createApp(prisma, producer);

const server = app.listen(config.port, () => {
  console.log(`[api] ouvindo em http://localhost:${config.port}`);
});

async function shutdown(signal: string) {
  console.log(`[api] ${signal} recebido, encerrando...`);
  server.close();
  await producer.close();
  await prisma.$disconnect();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
