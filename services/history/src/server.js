'use strict';

const Fastify = require('fastify');
const db = require('./db');

const PORT = Number(process.env.PORT) || 8080;

const app = Fastify({ logger: { level: process.env.LOG_LEVEL || 'info' } });

app.get('/healthz', async () => ({ status: 'ok' }));

app.get('/readyz', async (request, reply) => {
  try {
    await db.ping();
    return { status: 'ready' };
  } catch {
    return reply.code(503).send({ status: 'unavailable' });
  }
});

app.post('/reports', {
  schema: {
    body: {
      type: 'object',
      required: ['target', 'grade', 'score'],
      properties: {
        target: { type: 'string' },
        finalUrl: { type: 'string' },
        grade: { type: 'string' },
        score: { type: 'integer' },
        summary: { type: 'object' },
        findings: { type: 'array' },
        notObserved: { type: 'array' },
        meta: { type: 'object' },
      },
    },
  },
}, async (request, reply) => {
  const row = await db.insertReport(request.body);
  return reply.code(201).send({ id: row.id, createdAt: row.created_at });
});

app.get('/reports', async (request) => {
  const limit = Number(request.query.limit) || 20;
  const rows = await db.listReports(limit);
  return { reports: rows };
});

app.get('/reports/:id', async (request, reply) => {
  const row = await db.getReport(request.params.id);
  if (!row) return reply.code(404).send({ error: 'not_found' });
  return row;
});

async function start() {
  try {
    await db.migrate();
    await app.listen({ port: PORT, host: '0.0.0.0' });
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => app.close().then(() => db.close()).then(() => process.exit(0)));
}

start();
