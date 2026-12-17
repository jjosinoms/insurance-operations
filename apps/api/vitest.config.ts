import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    testTimeout: 30000,
    hookTimeout: 30000,
    // Testes de integração compartilham o mesmo banco: rodar em série.
    fileParallelism: false,
    env: {
      JWT_SECRET: 'segredo-de-teste-com-mais-de-16-caracteres',
      NODE_ENV: 'test',
    },
  },
});
