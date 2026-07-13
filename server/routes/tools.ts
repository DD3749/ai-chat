import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { SignJWT, jwtVerify } from 'jose';
import { z } from 'zod';
import type { AppConfig } from '../config';
import type { AuditStore } from '../lib/auditStore';
import type { MonitorEventStore } from '../lib/monitorEventStore';
import { stableHash } from '../lib/security';
import {
  executeServerTool,
  SERVER_TOOL_NAMES,
  validateServerToolArguments,
  type ToolName,
} from '../tools';
import type { RequirePrincipal } from '../types';

const toolNameSchema = z.enum(SERVER_TOOL_NAMES as [ToolName, ...ToolName[]]);
const authorizeSchema = z
  .object({
    toolName: toolNameSchema,
    args: z.record(z.string(), z.unknown()),
    userConfirmed: z.literal(true),
  })
  .strict();
const executeSchema = z
  .object({
    capability: z.string().min(20).max(4_000),
    args: z.record(z.string(), z.unknown()),
  })
  .strict();

function canonicalize(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalize(item)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

interface RegisterToolRoutesOptions {
  config: AppConfig;
  monitorStore: MonitorEventStore;
  auditStore: AuditStore;
  requirePrincipal: RequirePrincipal;
}

export async function registerToolRoutes(
  app: FastifyInstance,
  { config, monitorStore, auditStore, requirePrincipal }: RegisterToolRoutesOptions,
): Promise<void> {
  const secret = new TextEncoder().encode(config.toolCapabilitySecret);
  const usedCapabilities = new Map<string, number>();

  app.post('/api/tools/authorize', { preHandler: requirePrincipal }, async (request, reply) => {
    const principal = request.principal;
    if (!principal) return;
    const parsed = authorizeSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_TOOL_AUTHORIZATION' });

    const { toolName, args } = parsed.data;
    const validated = validateServerToolArguments(toolName, args);
    if (!validated.ok) return reply.code(400).send({ error: 'INVALID_TOOL_ARGUMENTS' });
    if (toolName === 'get_monitor_snapshot' && principal.role !== 'admin') {
      await auditStore.write({
        id: randomUUID(), traceId: request.id, timestamp: Date.now(), action: 'tool.authorize',
        outcome: 'denied', userId: principal.userId, workspaceId: principal.workspaceId,
        statusCode: 403, detail: toolName,
      });
      return reply.code(403).send({ error: 'ADMIN_REQUIRED_FOR_MONITOR_TOOL' });
    }

    const jti = randomUUID();
    const argsHash = stableHash(canonicalize(validated.args));
    const capability = await new SignJWT({
      toolName,
      argsHash,
      workspaceId: principal.workspaceId,
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(principal.userId)
      .setJti(jti)
      .setIssuedAt()
      .setExpirationTime('60s')
      .setIssuer('ai-chat-tool-policy')
      .setAudience('ai-chat-tool-executor')
      .sign(secret);

    await auditStore.write({
      id: randomUUID(), traceId: request.id, timestamp: Date.now(), action: 'tool.authorize',
      outcome: 'allowed', userId: principal.userId, workspaceId: principal.workspaceId,
      statusCode: 200, detail: `${toolName}:${jti}`,
    });
    return { capability, expiresIn: 60 };
  });

  app.post('/api/tools/execute', { preHandler: requirePrincipal }, async (request, reply) => {
    const principal = request.principal;
    if (!principal) return;
    const parsed = executeSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_TOOL_EXECUTION' });

    try {
      const { payload } = await jwtVerify(parsed.data.capability, secret, {
        issuer: 'ai-chat-tool-policy',
        audience: 'ai-chat-tool-executor',
      });
      const toolNameResult = toolNameSchema.safeParse(payload.toolName);
      if (
        !toolNameResult.success ||
        !payload.jti ||
        payload.sub !== principal.userId ||
        payload.workspaceId !== principal.workspaceId ||
        typeof payload.argsHash !== 'string'
      ) {
        return reply.code(403).send({ error: 'CAPABILITY_SCOPE_MISMATCH' });
      }

      const now = Date.now();
      for (const [jti, expiresAt] of usedCapabilities) {
        if (expiresAt <= now) usedCapabilities.delete(jti);
      }
      if (usedCapabilities.has(payload.jti)) {
        return reply.code(409).send({ error: 'CAPABILITY_ALREADY_USED' });
      }

      const validated = validateServerToolArguments(toolNameResult.data, parsed.data.args);
      if (!validated.ok) return reply.code(400).send({ error: 'INVALID_TOOL_ARGUMENTS' });
      if (stableHash(canonicalize(validated.args)) !== payload.argsHash) {
        return reply.code(403).send({ error: 'CAPABILITY_ARGUMENT_MISMATCH' });
      }

      usedCapabilities.set(payload.jti, (payload.exp ?? Math.ceil(now / 1000) + 60) * 1000);
      const result = await executeServerTool(
        toolNameResult.data,
        validated.args,
        principal.workspaceId,
        monitorStore,
      );
      await auditStore.write({
        id: randomUUID(), traceId: request.id, timestamp: Date.now(), action: 'tool.execute',
        outcome: 'completed', userId: principal.userId, workspaceId: principal.workspaceId,
        statusCode: 200, detail: `${toolNameResult.data}:${payload.jti}`,
      });
      return { result };
    } catch {
      return reply.code(403).send({ error: 'INVALID_OR_EXPIRED_CAPABILITY' });
    }
  });
}
