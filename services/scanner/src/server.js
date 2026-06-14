'use strict';

const Fastify = require('fastify');
const { scan, InvalidTargetError, BlockedTargetError } = require('./scan');

const PORT = Number(process.env.PORT) || 8080;

const app = Fastify({
  logger: { level: process.env.LOG_LEVEL || 'info' },
  bodyLimit: 4096,
});

app.get('/healthz', async () => ({ status: 'ok' }));
app.get('/readyz', async () => ({ status: 'ready' }));

app.post('/scan', {
  schema: {
    body: {
      type: 'object',
      required: ['url'],
      properties: { url: { type: 'string', minLength: 1, maxLength: 2048 } },
    },
  },
}, async (request, reply) => {
  try {
    return await scan(request.body.url.trim());
  } catch (err) {
    if (err instanceof InvalidTargetError) return reply.code(400).send({ error: 'invalid_target', message: err.message });
    if (err instanceof BlockedTargetError) return reply.code(400).send({ error: 'blocked_target', message: err.message });
    request.log.warn({ err: err.message }, 'scan failed');
    return reply.code(502).send({ error: 'scan_failed', message: 'The target could not be scanned.' });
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
