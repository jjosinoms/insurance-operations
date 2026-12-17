function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Variável de ambiente obrigatória ausente: ${name}`);
  return value;
}

export const config = {
  port: Number(process.env.API_PORT ?? 3333),
  databaseUrl: () => required('DATABASE_URL'),
  redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
  jwtSecret: () => {
    const secret = required('JWT_SECRET');
    if (secret.length < 16) throw new Error('JWT_SECRET deve ter pelo menos 16 caracteres');
    return secret;
  },
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '8h',
  corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:4200',
  isProduction: process.env.NODE_ENV === 'production',
};
