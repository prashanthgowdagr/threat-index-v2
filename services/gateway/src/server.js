'use strict';

const Fastify = require('fastify');
const { createClients, UpstreamError } = require('./clients');

function requireEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

const PORT = Number(process.env.PORT) || 8080;
const clients = createClients({
  scannerUrl: requireEnv('SCANNER_URL'),
  catalogUrl: requireEnv('CATALOG_URL'),
  historyUrl: requireEnv('HISTORY_URL'),
});

const app = Fastify({ logger: { level: process.env.LOG_LEVEL || 'info' }, bodyLimit: 4096 });

app.get('/healthz', async () => ({ status: 'ok' }));
app.get('/readyz', async () => ({ status: 'ready' }));

app.post('/api/scans', {
  schema: {
    body: {
      type: 'object',
      required: ['url'],
      properties: { url: { type: 'string', minLength: 1, maxLength: 2048 } },
    },
  },
}, async (request, reply) => {
  let scan;
  try {
    scan = await clients.scan(request.body.url.trim());
  } catch (err) {
    if (err instanceof UpstreamError && err.status === 400) {
      return reply.code(400).send(err.body || { error: 'invalid_target' });
    }
    request.log.error({ err: err.message }, 'scanner call failed');
    return reply.code(502).send({ error: 'scan_failed', message: 'The scanner service is unavailable.' });
  }

  // Annotate categories that an external passive scan cannot assess.
  let notObserved = [];
  try {
    const { manual } = await clients.coverage();
    const assessed = new Set(scan.findings.map((f) => f.category));
    notObserved = manual.filter((m) => !assessed.has(m.id));
  } catch (err) {
    request.log.warn({ err: err.message }, 'coverage lookup failed; omitting manual categories');
  }

  const report = { ...scan, notObserved };

  // Persistence is best-effort: a report is still returned if history is down.
  try {
    const { id, createdAt } = await clients.saveReport(report);
    report.id = id;
    report.createdAt = createdAt;
  } catch (err) {
    request.log.warn({ err: err.message }, 'report not persisted');
  }

  return report;
});

app.get('/api/scans', async (request, reply) => {
  try {
    const { reports } = await clients.listReports(Number(request.query.limit) || 20);
    return {
      reports: reports.map((r) => ({
        id: r.id, target: r.target, finalUrl: r.final_url,
        grade: r.grade, score: r.score, createdAt: r.created_at,
      })),
    };
  } catch (err) {
    request.log.error({ err: err.message }, 'history list failed');
    return reply.code(502).send({ error: 'history_unavailable' });
  }
});

app.get('/api/scans/:id', async (request, reply) => {
  try {
    const r = await clients.getReport(request.params.id);
    return {
      id: r.id, target: r.target, finalUrl: r.final_url, grade: r.grade, score: r.score,
      summary: r.summary, findings: r.findings, notObserved: r.not_observed, meta: r.meta,
      scannedAt: r.created_at, createdAt: r.created_at,
    };
  } catch (err) {
    if (err instanceof UpstreamError && err.status === 404) return reply.code(404).send({ error: 'not_found' });
    request.log.error({ err: err.message }, 'history get failed');
    return reply.code(502).send({ error: 'history_unavailable' });
  }
});

app.get('/api/catalog', async (request, reply) => {
  try {
    return await clients.categories();
  } catch (err) {
    request.log.error({ err: err.message }, 'catalog call failed');
    return reply.code(502).send({ error: 'catalog_unavailable' });
  }
});

async function start() {
  try {
    await app.listen({ port: PORT, host: '0.0.0.0' });
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => app.close().then(() => process.exit(0)));
}

start();
