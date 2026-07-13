import { randomUUID } from 'node:crypto';
import { basename, extname } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppConfig } from '../config';
import type { AuditStore } from '../lib/auditStore';
import { KnowledgeStore } from '../lib/knowledgeStore';
import { stableHash } from '../lib/security';
import type { RequirePrincipal } from '../types';

const supportedExtensions = new Set([
  '.txt', '.md', '.json', '.csv', '.ts', '.tsx', '.js', '.jsx', '.css', '.html',
  '.xml', '.yaml', '.yml',
]);

const uploadSchema = z
  .object({
    name: z.string().min(1).max(240),
    size: z.number().int().nonnegative(),
    type: z.string().max(200).default('text/plain'),
    text: z.string().min(1),
  })
  .strict();

const searchSchema = z
  .object({
    query: z.string().min(1).max(2_000),
    limit: z.number().int().min(1).max(10).default(4),
  })
  .strict();

interface RegisterKnowledgeRoutesOptions {
  config: AppConfig;
  knowledgeStore: KnowledgeStore;
  auditStore: AuditStore;
  requirePrincipal: RequirePrincipal;
}

export async function registerKnowledgeRoutes(
  app: FastifyInstance,
  { config, knowledgeStore, auditStore, requirePrincipal }: RegisterKnowledgeRoutesOptions,
): Promise<void> {
  app.get('/api/knowledge/files', { preHandler: requirePrincipal }, async (request) => {
    const principal = request.principal;
    if (!principal) return;
    return { files: await knowledgeStore.listFiles(principal.workspaceId) };
  });

  app.post('/api/knowledge/files', { preHandler: requirePrincipal }, async (request, reply) => {
    const principal = request.principal;
    if (!principal) return;
    const parsed = uploadSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_KNOWLEDGE_FILE' });
    const input = parsed.data;
    const extension = extname(input.name).toLowerCase();
    const safeName = basename(input.name);
    const measuredSize = Buffer.byteLength(input.text, 'utf8');

    if (
      safeName !== input.name ||
      !supportedExtensions.has(extension) ||
      input.size > config.knowledgeMaxFileBytes ||
      measuredSize > config.knowledgeMaxFileBytes
    ) {
      return reply.code(413).send({ error: 'KNOWLEDGE_FILE_NOT_ALLOWED' });
    }

    const currentFiles = await knowledgeStore.listFiles(principal.workspaceId);
    if (currentFiles.length >= config.knowledgeMaxFilesPerWorkspace) {
      return reply.code(409).send({ error: 'KNOWLEDGE_FILE_LIMIT_REACHED' });
    }

    const file = await knowledgeStore.createFile(principal, {
      id: randomUUID(),
      name: safeName,
      size: measuredSize,
      type: input.type || 'text/plain',
    });

    setImmediate(() => {
      void knowledgeStore.indexFile(principal.workspaceId, file.id, input.text);
    });
    await auditStore.write({
      id: randomUUID(),
      traceId: request.id,
      timestamp: Date.now(),
      action: 'knowledge.upload',
      outcome: 'allowed',
      userId: principal.userId,
      workspaceId: principal.workspaceId,
      statusCode: 202,
      detail: `${file.id}:${file.name}:${measuredSize}`,
    });
    return reply.code(202).send({ file });
  });

  app.get('/api/knowledge/files/:fileId/status', { preHandler: requirePrincipal }, async (request, reply) => {
    const principal = request.principal;
    if (!principal) return;
    const { fileId } = request.params as { fileId: string };
    const file = await knowledgeStore.getFile(principal.workspaceId, fileId);
    if (!file) return reply.code(404).send({ error: 'KNOWLEDGE_FILE_NOT_FOUND' });
    return { file };
  });

  app.delete('/api/knowledge/files/:fileId', { preHandler: requirePrincipal }, async (request, reply) => {
    const principal = request.principal;
    if (!principal) return;
    const { fileId } = request.params as { fileId: string };
    const file = await knowledgeStore.getFile(principal.workspaceId, fileId);
    if (!file) return reply.code(404).send({ error: 'KNOWLEDGE_FILE_NOT_FOUND' });
    if (principal.role !== 'admin' && file.ownerId !== principal.userId) {
      return reply.code(403).send({ error: 'KNOWLEDGE_FILE_FORBIDDEN' });
    }
    await knowledgeStore.deleteFile(principal.workspaceId, fileId);
    await auditStore.write({
      id: randomUUID(),
      traceId: request.id,
      timestamp: Date.now(),
      action: 'knowledge.delete',
      outcome: 'completed',
      userId: principal.userId,
      workspaceId: principal.workspaceId,
      statusCode: 204,
      detail: fileId,
    });
    return reply.code(204).send();
  });

  app.delete('/api/knowledge/files', { preHandler: requirePrincipal }, async (request, reply) => {
    const principal = request.principal;
    if (!principal) return;
    if (principal.role !== 'admin') return reply.code(403).send({ error: 'ADMIN_REQUIRED' });
    const deleted = await knowledgeStore.clear(principal.workspaceId);
    return { deleted };
  });

  app.post('/api/knowledge/search', { preHandler: requirePrincipal }, async (request, reply) => {
    const principal = request.principal;
    if (!principal) return;
    const parsed = searchSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_SEARCH_REQUEST' });
    const hits = await knowledgeStore.search(
      principal.workspaceId,
      parsed.data.query,
      parsed.data.limit,
    );
    await auditStore.write({
      id: randomUUID(),
      traceId: request.id,
      timestamp: Date.now(),
      action: 'knowledge.search',
      outcome: 'completed',
      userId: principal.userId,
      workspaceId: principal.workspaceId,
      statusCode: 200,
      detail: `queryHash=${stableHash(parsed.data.query).slice(0, 16)};hits=${hits.length}`,
    });
    return { hits };
  });
}
