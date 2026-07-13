import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AuditStore } from '../lib/auditStore';
import { MonitorEventStore } from '../lib/monitorEventStore';
import type { RequirePrincipal } from '../types';

const eventSchema = z
  .object({
    id: z.string().min(1).max(200),
    type: z.string().min(1).max(100),
    name: z.string().min(1).max(500),
    sessionId: z.string().min(1).max(200),
    timestamp: z.number().int().nonnegative(),
    severity: z.enum(['info', 'warning', 'error']),
    traceId: z.string().max(200).optional(),
    tags: z.record(z.string(), z.string().max(500)).optional(),
    payload: z.unknown(),
  })
  .strict();

const reportSchema = z
  .object({
    events: z.array(eventSchema).min(1).max(50),
  })
  .strict();

const limitSchema = z.coerce.number().int().min(1).max(500).default(100);

interface RegisterMonitorRoutesOptions {
  monitorStore: MonitorEventStore;
  auditStore: AuditStore;
  requirePrincipal: RequirePrincipal;
}

export async function registerMonitorRoutes(
  app: FastifyInstance,
  { monitorStore, auditStore, requirePrincipal }: RegisterMonitorRoutesOptions,
): Promise<void> {
  app.post('/api/monitor/report', { preHandler: requirePrincipal }, async (request, reply) => {
    const principal = request.principal;
    if (!principal) return;
    const parsed = reportSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'INVALID_MONITOR_BATCH' });
    }

    const accepted = await monitorStore.ingest(principal, parsed.data.events);
    await auditStore.write({
      id: randomUUID(),
      traceId: request.id,
      timestamp: Date.now(),
      action: 'monitor.ingest',
      outcome: 'completed',
      userId: principal.userId,
      workspaceId: principal.workspaceId,
      statusCode: 202,
      detail: `Accepted ${accepted} of ${parsed.data.events.length} events`,
    });
    return reply.code(202).send({ accepted });
  });

  app.get('/api/monitor/events', { preHandler: requirePrincipal }, async (request, reply) => {
    const principal = request.principal;
    if (!principal) return;
    if (principal.role !== 'admin') return reply.code(403).send({ error: 'ADMIN_REQUIRED' });
    const parsedLimit = limitSchema.safeParse((request.query as { limit?: unknown }).limit);
    if (!parsedLimit.success) return reply.code(400).send({ error: 'INVALID_LIMIT' });
    return { events: await monitorStore.recent(principal.workspaceId, parsedLimit.data) };
  });

  app.get('/api/monitor/summary', { preHandler: requirePrincipal }, async (request, reply) => {
    const principal = request.principal;
    if (!principal) return;
    if (principal.role !== 'admin') return reply.code(403).send({ error: 'ADMIN_REQUIRED' });
    return { summary: await monitorStore.summary(principal.workspaceId) };
  });
}
