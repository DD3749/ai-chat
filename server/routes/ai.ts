import { createHash, randomUUID } from 'node:crypto';
import { Readable, Transform } from 'node:stream';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppConfig } from '../config';
import type { AuditStore } from '../lib/auditStore';
import {
  createSafePreview,
  DailyTokenQuota,
  estimateMessageTokens,
  SlidingWindowRateLimiter,
} from '../lib/security';
import {
  SERVER_TOOL_NAMES,
  toChatCompletionTools,
  toResponsesTools,
  type ToolName,
} from '../tools';
import type { RequirePrincipal } from '../types';

const toolCallSchema = z
  .object({
    id: z.string().min(1).max(200),
    name: z.string().min(1).max(100),
    arguments: z.string().max(100_000),
  })
  .strict();

const messageSchema = z
  .object({
    id: z.string().max(200).optional(),
    role: z.enum(['user', 'assistant', 'system', 'tool']),
    content: z.string().max(200_000),
    name: z.string().max(200).optional(),
    tool_calls: z.array(toolCallSchema).max(20).optional(),
    createdAt: z.number().optional(),
  })
  .strict();

const aiRequestSchema = z
  .object({
    provider: z.enum(['ollama', 'openai', 'deepseek']),
    model: z.string().min(1).max(200),
    apiMode: z.enum(['chat-completions', 'responses']).default('chat-completions'),
    messages: z.array(messageSchema).min(1),
    enabledTools: z.array(z.enum(SERVER_TOOL_NAMES as [ToolName, ...ToolName[]])).max(10).default([]),
  })
  .strict();

type AIRequest = z.infer<typeof aiRequestSchema>;

interface RegisterAIRouteOptions {
  config: AppConfig;
  auditStore: AuditStore;
  requirePrincipal: RequirePrincipal;
}

const providerIds = ['openai', 'deepseek', 'ollama'] as const;

function createProviderCatalog(config: AppConfig) {
  const providers = {
    openai: {
      available: config.mockLlm || Boolean(config.providers.openai.apiKey),
      models: [...config.providers.openai.models],
      defaultModel: [...config.providers.openai.models][0] ?? '',
    },
    deepseek: {
      available: config.mockLlm || Boolean(config.providers.deepseek.apiKey),
      models: [...config.providers.deepseek.models],
      defaultModel: [...config.providers.deepseek.models][0] ?? '',
    },
    ollama: {
      available: true,
      models: [...config.providers.ollama.models],
      defaultModel: [...config.providers.ollama.models][0] ?? '',
    },
  };
  const defaultProvider = providerIds.find(
    (provider) => providers[provider].available && providers[provider].models.length > 0,
  ) ?? 'ollama';
  const catalog = {
    mockLlm: config.mockLlm,
    defaultProvider,
    openaiApiMode: config.openaiApiMode,
    providers,
  };
  const revision = createHash('sha256')
    .update(JSON.stringify(catalog))
    .digest('hex')
    .slice(0, 16);

  return { revision, ...catalog };
}

function toProviderMessages(messages: AIRequest['messages']) {
  return messages.map((message) => {
    const payload: Record<string, unknown> = {
      role: message.role,
      content: message.content,
    };
    if (message.role === 'assistant' && message.tool_calls) {
      payload.tool_calls = message.tool_calls.map((toolCall) => ({
        id: toolCall.id,
        type: 'function',
        function: {
          name: toolCall.name,
          arguments: toolCall.arguments,
        },
      }));
    }
    if (message.role === 'tool' && message.name) {
      payload.tool_call_id = message.name;
    }
    return payload;
  });
}

function toResponsesInput(messages: AIRequest['messages']) {
  const input: Array<Record<string, unknown>> = [];
  for (const message of messages) {
    if (message.role === 'tool' && message.name) {
      input.push({
        type: 'function_call_output',
        call_id: message.name,
        output: message.content,
      });
      continue;
    }

    if (message.role === 'assistant' && message.tool_calls) {
      for (const toolCall of message.tool_calls) {
        input.push({
          type: 'function_call',
          call_id: toolCall.id,
          name: toolCall.name,
          arguments: toolCall.arguments,
        });
      }
    }

    if (message.role !== 'tool' && message.content) {
      input.push({
        role: message.role,
        content: message.content,
      });
    }
  }
  return input;
}

function createUpstreamRequest(config: AppConfig, body: AIRequest) {
  const providerConfig = config.providers[body.provider];
  const tools = body.enabledTools;

  if (body.provider === 'ollama') {
    return {
      url: `${providerConfig.baseUrl}/api/chat`,
      headers: { 'content-type': 'application/json' },
      payload: {
        model: body.model,
        messages: toProviderMessages(body.messages),
        stream: true,
        ...(tools.length > 0 ? { tools: toChatCompletionTools(tools) } : {}),
      },
    };
  }

  const headers = {
    'content-type': 'application/json',
    authorization: `Bearer ${providerConfig.apiKey ?? ''}`,
  };

  if (body.provider === 'openai' && body.apiMode === 'responses') {
    return {
      url: `${providerConfig.baseUrl}/responses`,
      headers,
      payload: {
        model: body.model,
        input: toResponsesInput(body.messages),
        stream: true,
        ...(tools.length > 0 ? { tools: toResponsesTools(tools) } : {}),
      },
    };
  }

  return {
    url: `${providerConfig.baseUrl}/chat/completions`,
    headers,
    payload: {
      model: body.model,
      messages: toProviderMessages(body.messages),
      stream: true,
      ...(tools.length > 0
        ? { tools: toChatCompletionTools(tools), tool_choice: 'auto' }
        : {}),
    },
  };
}

function createMockStream(body: AIRequest): { stream: Readable; contentType: string } {
  const wantsTimeTool = body.messages.some(
    (message) => message.role === 'user' && message.content.includes('调用时间工具'),
  );
  const hasToolResult = body.messages.some((message) => message.role === 'tool');
  const text = hasToolResult
    ? '工具执行完成，服务端时间已获取。'
    : 'Production AI gateway is ready.';
  if (body.provider === 'ollama') {
    if (wantsTimeTool && !hasToolResult) {
      return {
        stream: Readable.from([
          `${JSON.stringify({
            message: {
              content: '',
              tool_calls: [{ function: { name: 'get_current_time', arguments: {} } }],
            },
            done: false,
          })}\n`,
          `${JSON.stringify({ message: { content: '' }, done: true })}\n`,
        ]),
        contentType: 'application/x-ndjson; charset=utf-8',
      };
    }
    return {
      stream: Readable.from([
        `${JSON.stringify({ message: { content: text }, done: false })}\n`,
        `${JSON.stringify({ message: { content: '' }, done: true })}\n`,
      ]),
      contentType: 'application/x-ndjson; charset=utf-8',
    };
  }

  if (body.provider === 'openai' && body.apiMode === 'responses') {
    if (wantsTimeTool && !hasToolResult) {
      const item = {
        id: 'mock-time-item',
        type: 'function_call',
        call_id: 'mock-time-call',
        name: 'get_current_time',
        arguments: '{}',
      };
      return {
        stream: Readable.from([
          `event: response.created\ndata: ${JSON.stringify({ type: 'response.created' })}\n\n`,
          `event: response.output_item.added\ndata: ${JSON.stringify({
            type: 'response.output_item.added',
            output_index: 0,
            item,
          })}\n\n`,
          `event: response.completed\ndata: ${JSON.stringify({ type: 'response.completed' })}\n\n`,
        ]),
        contentType: 'text/event-stream; charset=utf-8',
      };
    }
    return {
      stream: Readable.from([
        `event: response.created\ndata: ${JSON.stringify({ type: 'response.created' })}\n\n`,
        `event: response.output_text.delta\ndata: ${JSON.stringify({ type: 'response.output_text.delta', delta: text })}\n\n`,
        `event: response.completed\ndata: ${JSON.stringify({ type: 'response.completed' })}\n\n`,
      ]),
      contentType: 'text/event-stream; charset=utf-8',
    };
  }

  if (wantsTimeTool && !hasToolResult) {
    return {
      stream: Readable.from([
        `data: ${JSON.stringify({
          choices: [{
            delta: {
              tool_calls: [{
                index: 0,
                id: 'mock-time-call',
                type: 'function',
                function: { name: 'get_current_time', arguments: '{}' },
              }],
            },
          }],
        })}\n\n`,
        'data: [DONE]\n\n',
      ]),
      contentType: 'text/event-stream; charset=utf-8',
    };
  }

  return {
    stream: Readable.from([
      `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`,
      'data: [DONE]\n\n',
    ]),
    contentType: 'text/event-stream; charset=utf-8',
  };
}

export async function registerAIRoute(
  app: FastifyInstance,
  { config, auditStore, requirePrincipal }: RegisterAIRouteOptions,
): Promise<void> {
  const limiter = new SlidingWindowRateLimiter(config.aiRequestsPerMinute, 60_000);
  const quota = new DailyTokenQuota(config.aiDailyTokenBudget);

  app.get('/api/ai/catalog', { preHandler: requirePrincipal }, async () =>
    createProviderCatalog(config));

  app.post('/api/ai/chat', { preHandler: requirePrincipal }, async (request, reply) => {
    const startedAt = Date.now();
    const traceId = request.id || randomUUID();
    const principal = request.principal;
    if (!principal) return;

    const parsed = aiRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      await auditStore.write({
        id: randomUUID(),
        traceId,
        timestamp: startedAt,
        action: 'ai.chat',
        outcome: 'denied',
        userId: principal.userId,
        workspaceId: principal.workspaceId,
        statusCode: 400,
        detail: 'Invalid request schema',
      });
      return reply.code(400).send({
        error: 'INVALID_REQUEST',
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      });
    }

    const body = parsed.data;
    const promptTokens = estimateMessageTokens(body.messages);
    const auditBase = {
      traceId,
      userId: principal.userId,
      workspaceId: principal.workspaceId,
      provider: body.provider,
      model: body.model,
      promptTokens,
      preview: createSafePreview(body.messages),
    };

    if (body.messages.length > config.aiMaxMessages || promptTokens > config.aiMaxPromptTokens) {
      await auditStore.write({
        id: randomUUID(),
        timestamp: startedAt,
        action: 'ai.chat',
        outcome: 'denied',
        statusCode: 413,
        detail: 'Prompt policy limit exceeded',
        ...auditBase,
      });
      return reply.code(413).send({ error: 'PROMPT_LIMIT_EXCEEDED' });
    }

    const rateResult = limiter.consume(principal.userId);
    if (!rateResult.allowed) {
      reply.header('retry-after', Math.ceil(rateResult.retryAfterMs / 1000));
      await auditStore.write({
        id: randomUUID(),
        timestamp: startedAt,
        action: 'ai.chat',
        outcome: 'denied',
        statusCode: 429,
        detail: 'Per-user request rate exceeded',
        ...auditBase,
      });
      return reply.code(429).send({ error: 'RATE_LIMITED' });
    }

    const quotaResult = quota.consume(principal.userId, promptTokens);
    if (!quotaResult.allowed) {
      await auditStore.write({
        id: randomUUID(),
        timestamp: startedAt,
        action: 'ai.chat',
        outcome: 'denied',
        statusCode: 429,
        detail: 'Daily token budget exceeded',
        ...auditBase,
      });
      return reply.code(429).send({
        error: 'TOKEN_BUDGET_EXCEEDED',
        remaining: quotaResult.remaining,
      });
    }

    const providerConfig = config.providers[body.provider];
    if (!providerConfig.models.has(body.model)) {
      await auditStore.write({
        id: randomUUID(),
        timestamp: startedAt,
        action: 'ai.chat',
        outcome: 'denied',
        statusCode: 403,
        detail: 'Model is not allowlisted',
        ...auditBase,
      });
      return reply.code(403).send({ error: 'MODEL_NOT_ALLOWED' });
    }

    if (body.provider === 'openai' && body.apiMode !== config.openaiApiMode) {
      await auditStore.write({
        id: randomUUID(),
        timestamp: startedAt,
        action: 'ai.chat',
        outcome: 'denied',
        statusCode: 403,
        detail: 'OpenAI API mode is not enabled by server policy',
        ...auditBase,
      });
      return reply.code(403).send({ error: 'API_MODE_NOT_ALLOWED' });
    }

    if (body.provider !== 'ollama' && !providerConfig.apiKey && !config.mockLlm) {
      await auditStore.write({
        id: randomUUID(),
        timestamp: startedAt,
        action: 'ai.chat',
        outcome: 'failed',
        statusCode: 503,
        detail: 'Provider credential is not configured',
        ...auditBase,
      });
      return reply.code(503).send({ error: 'PROVIDER_NOT_CONFIGURED' });
    }

    const abortController = new AbortController();
    const timeout = setTimeout(() => abortController.abort(), config.upstreamTimeoutMs);
    let cleanedUp = false;
    let streamHandedOff = false;
    const cleanup = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      clearTimeout(timeout);
      request.raw.off('aborted', abortOnDisconnect);
      reply.raw.off('close', abortOnDisconnect);
    };
    const abortOnDisconnect = () => {
      if (!reply.raw.writableEnded) abortController.abort();
      cleanup();
    };
    request.raw.once('aborted', abortOnDisconnect);
    reply.raw.once('close', abortOnDisconnect);

    try {
      let source: Readable;
      let contentType: string;

      if (config.mockLlm) {
        const mock = createMockStream(body);
        source = mock.stream;
        contentType = mock.contentType;
      } else {
        const upstream = createUpstreamRequest(config, body);
        const response = await fetch(upstream.url, {
          method: 'POST',
          headers: upstream.headers,
          body: JSON.stringify(upstream.payload),
          signal: abortController.signal,
        });

        if (!response.ok || !response.body) {
          const detail = (await response.text()).slice(0, 500);
          await auditStore.write({
            id: randomUUID(),
            timestamp: startedAt,
            action: 'ai.chat',
            outcome: 'failed',
            statusCode: response.status,
            durationMs: Date.now() - startedAt,
            detail: `Upstream rejected request: ${detail}`,
            ...auditBase,
          });
          cleanup();
          return reply.code(502).send({
            error: 'UPSTREAM_ERROR',
            upstreamStatus: response.status,
            traceId,
          });
        }

        source = Readable.fromWeb(response.body as never);
        contentType = response.headers.get('content-type') ?? 'application/octet-stream';
      }

      let completed = false;
      const auditTransform = new Transform({
        transform(chunk, _encoding, callback) {
          callback(null, chunk);
        },
        final(callback) {
          completed = true;
          void auditStore.write({
            id: randomUUID(),
            timestamp: startedAt,
            action: 'ai.chat',
            outcome: 'completed',
            statusCode: 200,
            durationMs: Date.now() - startedAt,
            ...auditBase,
          });
          callback();
        },
      });

      source.once('error', (error) => auditTransform.destroy(error));
      reply
        .header('content-type', contentType)
        .header('cache-control', 'no-cache, no-store')
        .header('x-accel-buffering', 'no')
        .header('x-trace-id', traceId);

      auditTransform.once('close', () => {
        if (!completed) {
          void auditStore.write({
            id: randomUUID(),
            timestamp: startedAt,
            action: 'ai.chat',
            outcome: 'aborted',
            statusCode: 499,
            durationMs: Date.now() - startedAt,
            ...auditBase,
          });
        }
        cleanup();
      });

      const sentReply = reply.send(source.pipe(auditTransform));
      streamHandedOff = true;
      return sentReply;
    } catch (error) {
      const aborted = abortController.signal.aborted;
      await auditStore.write({
        id: randomUUID(),
        timestamp: startedAt,
        action: 'ai.chat',
        outcome: aborted ? 'aborted' : 'failed',
        statusCode: aborted ? 504 : 502,
        durationMs: Date.now() - startedAt,
        detail: error instanceof Error ? error.message : 'Unknown upstream error',
        ...auditBase,
      });
      if (!reply.sent) {
        return reply.code(aborted ? 504 : 502).send({
          error: aborted ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_UNAVAILABLE',
          traceId,
        });
      }
    } finally {
      if (!streamHandedOff) cleanup();
    }
  });
}
