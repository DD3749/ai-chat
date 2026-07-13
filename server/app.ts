import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import staticFiles from '@fastify/static';
import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import { basename } from 'node:path';
import type { AppConfig } from './config';
import { AuditStore } from './lib/auditStore';
import { MonitorEventStore } from './lib/monitorEventStore';
import { KnowledgeStore } from './lib/knowledgeStore';
import { MetricsRegistry } from './lib/metrics';
import { registerAuth } from './plugins/auth';
import { registerAIRoute } from './routes/ai';
import { registerMonitorRoutes } from './routes/monitor';
import { registerKnowledgeRoutes } from './routes/knowledge';
import { registerToolRoutes } from './routes/tools';
import { registerOperationsRoutes } from './routes/operations';

interface BuildAppOptions {
  config: AppConfig;
  auditStore?: AuditStore;
  monitorStore?: MonitorEventStore;
  knowledgeStore?: KnowledgeStore;
}

export async function buildApp({
  config,
  auditStore,
  monitorStore,
  knowledgeStore,
}: BuildAppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger: config.logLevel === 'silent' ? false : { level: config.logLevel },
    bodyLimit: 2 * 1024 * 1024,
    requestIdHeader: 'x-request-id',
    trustProxy: config.trustProxy,
  });

  const metrics = new MetricsRegistry();
  const requestStartedAt = new WeakMap<object, bigint>();
  app.addHook('onRequest', async (request) => {
    requestStartedAt.set(request, process.hrtime.bigint());
  });
  app.addHook('onResponse', async (request, reply) => {
    const startedAt = requestStartedAt.get(request);
    const durationMs = startedAt
      ? Number(process.hrtime.bigint() - startedAt) / 1_000_000
      : 0;
    const labels = {
      method: request.method,
      route: request.routeOptions.url ?? 'unmatched',
      status: String(reply.statusCode),
    };
    metrics.increment('http_requests_total', labels);
    metrics.increment('http_request_duration_ms_sum', labels, durationMs);
    metrics.increment('http_request_duration_ms_count', labels);
  });

  await app.register(cookie);
  await app.register(cors, {
    credentials: true,
    origin(origin, callback) {
      if (!origin || config.corsOrigins.has(origin)) {
        callback(null, true);
        return;
      }
      const error = new Error('Origin is not allowed') as FastifyError;
      error.statusCode = 403;
      callback(error, false);
    },
  });
  await app.register(helmet, {
    contentSecurityPolicy: config.nodeEnv === 'production',
  });
  await app.register(rateLimit, {
    global: true,
    max: 300,
    timeWindow: '1 minute',
  });

  const resolvedAuditStore = auditStore ?? new AuditStore(
    config.ephemeralStores ? null : config.auditLogPath,
  );
  const resolvedMonitorStore = monitorStore ?? new MonitorEventStore(
    config.ephemeralStores ? null : config.monitorStorePath,
  );
  const resolvedKnowledgeStore = knowledgeStore ?? new KnowledgeStore(
    config.ephemeralStores ? null : config.knowledgeStorePath,
  );
  const { requirePrincipal } = await registerAuth(app, config);

  app.get('/health/live', async () => ({ status: 'ok' }));
  app.get('/health/ready', async () => ({
    status: 'ready',
    authMode: config.authMode,
    mockLlm: config.mockLlm,
  }));

  await registerAIRoute(app, {
    config,
    auditStore: resolvedAuditStore,
    requirePrincipal,
  });
  await registerMonitorRoutes(app, {
    monitorStore: resolvedMonitorStore,
    auditStore: resolvedAuditStore,
    requirePrincipal,
  });
  await registerKnowledgeRoutes(app, {
    config,
    knowledgeStore: resolvedKnowledgeStore,
    auditStore: resolvedAuditStore,
    requirePrincipal,
  });
  await registerToolRoutes(app, {
    config,
    monitorStore: resolvedMonitorStore,
    auditStore: resolvedAuditStore,
    requirePrincipal,
  });
  await registerOperationsRoutes(app, {
    config,
    metrics,
    auditStore: resolvedAuditStore,
    requirePrincipal,
  });

  if (config.serveStatic) {
    await app.register(staticFiles, {
      root: config.staticDir,
      prefix: '/',
      setHeaders(response, filePath) {
        if (basename(filePath) === 'index.html') {
          response.header('cache-control', 'no-cache');
        } else if (filePath.includes('assets')) {
          response.header('cache-control', 'public, max-age=31536000, immutable');
        }
      },
    });
    app.setNotFoundHandler((request, reply) => {
      if (request.method === 'GET' && request.headers.accept?.includes('text/html')) {
        return reply.sendFile('index.html');
      }
      return reply.code(404).send({ error: 'NOT_FOUND' });
    });
  }

  app.setErrorHandler((error: FastifyError, request, reply) => {
    request.log.error({ err: error, requestId: request.id }, 'request failed');
    const statusCode = error.statusCode && error.statusCode < 500 ? error.statusCode : 500;
    void reply.code(statusCode).send({
      error: statusCode === 500 ? 'INTERNAL_SERVER_ERROR' : 'REQUEST_FAILED',
      traceId: request.id,
    });
  });

  return app;
}
