import { timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { AppConfig } from '../config';
import type { AuditStore } from '../lib/auditStore';
import type { MetricsRegistry } from '../lib/metrics';
import type { RequirePrincipal } from '../types';

function safeTokenEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

interface RegisterOperationsRoutesOptions {
  config: AppConfig;
  metrics: MetricsRegistry;
  auditStore: AuditStore;
  requirePrincipal: RequirePrincipal;
}

export async function registerOperationsRoutes(
  app: FastifyInstance,
  { config, metrics, auditStore, requirePrincipal }: RegisterOperationsRoutesOptions,
): Promise<void> {
  app.get('/metrics', async (request, reply) => {
    if (config.metricsToken) {
      const authorization = request.headers.authorization ?? '';
      const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
      if (!safeTokenEqual(token, config.metricsToken)) {
        return reply.code(401).send({ error: 'METRICS_AUTH_REQUIRED' });
      }
    }
    return reply.type('text/plain; version=0.0.4; charset=utf-8').send(metrics.render());
  });

  app.get('/api/workspaces/current', { preHandler: requirePrincipal }, async (request) => {
    const principal = request.principal;
    if (!principal) return;
    const permissions = [
      'ai:chat',
      'knowledge:read',
      'knowledge:write-own',
      'tool:execute',
      ...(principal.role === 'admin'
        ? ['knowledge:admin', 'monitor:read', 'audit:read', 'tool:monitor']
        : []),
    ];
    return {
      workspace: { id: principal.workspaceId },
      membership: { userId: principal.userId, role: principal.role, permissions },
    };
  });

  app.get('/api/audit/recent', { preHandler: requirePrincipal }, async (request, reply) => {
    const principal = request.principal;
    if (!principal) return;
    if (principal.role !== 'admin') return reply.code(403).send({ error: 'ADMIN_REQUIRED' });
    const records = auditStore
      .recent(200)
      .filter((record) => record.workspaceId === principal.workspaceId);
    return { records };
  });
}
