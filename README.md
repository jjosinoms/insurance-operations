# Insurance Operations — Painel da Corretora + Motor Assíncrono

Projeto de portfólio de **Jonas Josino**, construído com apoio de IA, que combina dois
sistemas em um só produto demonstrável:

1. **Painel operacional para corretoras de seguros** — clientes, cotações com
   formulário multi-etapa, apólices, renovações e alertas.
2. **Motor assíncrono de alertas de renovação e relatórios em lote** — filas
   Redis/BullMQ com workers, idempotência, retentativas com backoff exponencial,
   dead-letter queue (DLQ), rastreamento de progresso e falhas parciais.

> **Honestidade:** é um projeto de portfólio. Não tem clientes reais, não está em
> produção e o cálculo de prêmio é simplificado e ilustrativo (as taxas estão
> explícitas no código). Os dados do seed são fictícios e o envio de alertas é
> simulado em log — nenhum e-mail ou WhatsApp real é disparado.

## Stack

| Camada | Tecnologia |
| --- | --- |
| Frontend | Angular 22 (standalone components, signals, reactive forms) |
| API | Node.js + TypeScript + Express 5 + Zod |
| Banco | PostgreSQL 16 + Prisma (migrações versionadas) |
| Filas | Redis 7 + BullMQ (workers separados da API) |
| Auth | JWT + bcrypt, papéis ADMIN / BROKER / VIEWER |
| Testes | Vitest + Supertest (unitários e integração com banco real) |
| Infra | Docker Compose (db, redis, api, worker, web) + GitHub Actions |

## Funcionalidades

- **Dashboard** com indicadores da carteira (clientes, cotações abertas, apólices
  vencendo em 30 dias, alertas pendentes, prêmio total).
- **Clientes** com validação de CPF/CNPJ (dígitos verificadores), busca e
  prevenção de duplicidade por documento.
- **Cotações** com formulário reativo multi-etapa (cliente/produto → cobertura/
  risco com preview de prêmio calculado pela API → revisão), máquina de estados
  (`DRAFT → SENT → APPROVED → CONVERTED`), controle otimista de versão (conflito
  retorna 409) e conversão em apólice dentro de transação.
- **Apólices** com status derivado da data (ativa / vencendo / vencida), janela de
  renovação de 45 dias e renovação transacional que impede dupla renovação.
- **Alertas de renovação** gerados pelo worker nos marcos de 30/15/7/1 dias antes
  do vencimento, com chave de idempotência por apólice+marco: rodar a varredura
  duas vezes não duplica nem reenvia alertas.
- **Relatórios em lote** (renovações dos próximos N dias ou resumo da carteira)
  processados em segundo plano com progresso item a item; falha em um item gera
  status `PARTIAL` sem perder os demais.
- **DLQ**: jobs que esgotam as 5 retentativas (backoff exponencial) vão para a
  fila `dead-letter` e são persistidos em `FailedJob` para inspeção (endpoint
  somente admin).

## Arquitetura

```
apps/
  web/   Angular (standalone + signals + reactive forms)
  api/   Express + Prisma + BullMQ
    src/domain/    regras puras testáveis (prêmio, renovação, documentos, transições)
    src/http/      rotas, auth, paginação, tratamento de erros
    src/queue/     producer (BullMQ), processors (scan/relatório), sender
    src/worker.ts  processo worker (filas renewal-alerts e batch-reports)
    prisma/        schema, migrações versionadas e seed fictício
```

Decisões relevantes:

- **Prêmio sempre calculado no servidor**; o frontend só pede um preview. O
  cliente nunca envia o valor final.
- **Idempotência em três níveis**: `jobId` determinístico no BullMQ, tabela
  `ProcessedJob` para o job inteiro e chaves únicas no banco para alertas e
  relatórios.
- **Transações** onde a consistência importa (conversão de cotação, renovação).
- **VIEWER é somente leitura**; mutações exigem BROKER ou ADMIN.
- Token JWT guardado em `sessionStorage` no frontend (some ao fechar a aba).
  Para produção, o ideal seria cookie `httpOnly` + refresh token — registrado
  como limitação consciente.

## Como rodar

### Com Docker (recomendado)

```bash
docker compose up --build
docker compose exec api npx prisma migrate deploy
docker compose exec api npm run db:seed
```

- Frontend: http://localhost:4200
- API: http://localhost:3333/health
- Login demo: `admin@demo.local` / `demo-admin-123` ou
  `corretor@demo.local` / `demo-broker-123` (somente desenvolvimento local)

### Sem Docker

Pré-requisitos: Node 20+, PostgreSQL e Redis rodando.

```bash
cp .env.example .env   # ajuste DATABASE_URL, REDIS_URL e JWT_SECRET
npm run install:all
npm run db:migrate
npm run db:seed
npm run dev:api        # terminal 1
npm run dev:worker     # terminal 2
npm run dev:web        # terminal 3
```

## Testes

```bash
npm test   # API (unitários + integração) e frontend
```

Os testes de integração da API usam um PostgreSQL real (variável
`DATABASE_URL`) e cobrem autenticação/autorização, duplicidade, cálculo de
prêmio no servidor, transições inválidas, conflito de versão, conversão e
renovação transacionais, idempotência de alertas/relatórios e falhas parciais.
O CI (`.github/workflows/ci.yml`) sobe PostgreSQL e Redis como serviços,
aplica as migrações e roda build + testes dos dois apps.

## Segurança

- Nenhum segredo no código; configuração por variáveis de ambiente
  (`.env.example` documenta tudo, `.env` está no `.gitignore`).
- Senhas com bcrypt; login com rate limit e resposta de tempo equalizada.
- Validação de entrada com Zod em todas as rotas; erros internos não vazam
  detalhes para o cliente.
- Helmet, CORS restrito à origem configurada, limite de tamanho de JSON.
- Containers rodam como usuário não-root (`node`).

## Limitações conhecidas

- Envio de alertas é simulado (log). Produção exigiria provedor de e-mail/
  WhatsApp e consentimento LGPD dos clientes.
- Cálculo de prêmio ilustrativo; seguradoras reais têm tabelas próprias.
- Sem refresh token nem recuperação de senha.
- Relatório fica em JSON no banco; exportação CSV/PDF é evolução natural.
- Varredura de renovações é disparada pela API; em produção, agendar (cron)
  uma vez ao dia — a chave de idempotência já é diária.

## Licença

MIT — veja [LICENSE](LICENSE).
