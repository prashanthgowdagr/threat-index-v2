'use strict';

const Fastify = require('fastify');
const { categories, manualCoverage } = require('./data');

const PORT = Number(process.env.PORT) || 8080;

const app = Fastify({ logger: { level: process.env.LOG_LEVEL || 'info' } });

app.get('/healthz', async () => ({ status: 'ok' }));
app.get('/readyz', async () => ({ status: 'ready' }));

app.get('/categories', async () => ({ categories }));
app.get('/coverage', async () => ({ manual: manualCoverage }));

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
