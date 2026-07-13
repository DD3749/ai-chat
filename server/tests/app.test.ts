import assert from 'node:assert/strict';
import test from 'node:test';
import bcrypt from 'bcryptjs';
import { SignJWT } from 'jose';
import { buildApp } from '../app';
import { loadConfig } from '../config';
import { AuditStore } from '../lib/auditStore';
import { KnowledgeStore } from '../lib/knowledgeStore';
import { MonitorEventStore } from '../lib/monitorEventStore';

function createTestConfig(overrides: NodeJS.ProcessEnv = {}) {
  return loadConfig({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    AUTH_MODE: 'demo',
    MOCK_LLM: 'true',
    OPENAI_MODELS: 'gpt-4o-mini',
    OLLAMA_MODELS: 'qwen2.5-coder:7b',
    DEEPSEEK_MODELS: 'deepseek-chat',
    AI_REQUESTS_PER_MINUTE: '20',
    AI_DAILY_TOKEN_BUDGET: '100000',
    EPHEMERAL_STORES: 'true',
    ...overrides,
  });
}

const validBody = {
  provider: 'openai',
  model: 'gpt-4o-mini',
  apiMode: 'responses',
  messages: [{ id: 'm1', role: 'user', content: 'hello', createdAt: 1 }],
  enabledTools: ['get_current_time'],
};

test('health and demo session endpoints are available', async (t) => {
  const app = await buildApp({ config: createTestConfig() });
  t.after(() => app.close());

  const health = await app.inject({ method: 'GET', url: '/health/live' });
  assert.equal(health.statusCode, 200);
  assert.deepEqual(health.json(), { status: 'ok' });

  const session = await app.inject({ method: 'GET', url: '/api/auth/session' });
  assert.equal(session.statusCode, 200);
  assert.equal(session.json().principal.workspaceId, 'workspace_demo');
  const setCookie = session.headers['set-cookie'];
  assert.match(Array.isArray(setCookie) ? setCookie.join(';') : (setCookie ?? ''), /HttpOnly/i);
});

test('AI catalog exposes server-owned model choices without credentials', async (t) => {
  const app = await buildApp({ config: createTestConfig() });
  t.after(() => app.close());

  const response = await app.inject({ method: 'GET', url: '/api/ai/catalog' });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json().providers.openai.models, ['gpt-4o-mini']);
  assert.equal(response.json().providers.openai.defaultModel, 'gpt-4o-mini');
  assert.equal(response.json().defaultProvider, 'openai');
  assert.equal(response.json().openaiApiMode, 'responses');
  assert.equal(typeof response.json().revision, 'string');
  assert.doesNotMatch(response.body, /apiKey|baseUrl|server-only-test-key/i);
});

test('production enables CSP and rejects disallowed CORS origins with 403', async (t) => {
  const app = await buildApp({
    config: createTestConfig({
      NODE_ENV: 'production',
      AUTH_MODE: 'local',
      SESSION_SECRET: 'production-session-secret-at-least-32-characters',
      BOOTSTRAP_ADMIN_PASSWORD_HASH: bcrypt.hashSync('strong-test-password', 4),
      METRICS_TOKEN: 'production-metrics-token-long-enough',
      TOOL_CAPABILITY_SECRET: 'production-tool-capability-secret-long-enough',
      CORS_ORIGINS: 'https://chat.example.com',
    }),
  });
  t.after(() => app.close());

  const allowed = await app.inject({
    method: 'GET',
    url: '/health/live',
    headers: { origin: 'https://chat.example.com' },
  });
  const denied = await app.inject({
    method: 'GET',
    url: '/health/live',
    headers: { origin: 'https://evil.example.com' },
  });

  assert.equal(allowed.statusCode, 200);
  assert.match(String(allowed.headers['content-security-policy']), /default-src 'self'/);
  assert.equal(denied.statusCode, 403);
});

test('AI gateway rejects client-owned credentials and non-allowlisted models', async (t) => {
  const app = await buildApp({ config: createTestConfig() });
  t.after(() => app.close());

  const leakedCredential = await app.inject({
    method: 'POST',
    url: '/api/ai/chat',
    payload: { ...validBody, apiKey: 'sk-client-key' },
  });
  assert.equal(leakedCredential.statusCode, 400);

  const disallowedModel = await app.inject({
    method: 'POST',
    url: '/api/ai/chat',
    payload: { ...validBody, model: 'unapproved-model' },
  });
  assert.equal(disallowedModel.statusCode, 403);
  assert.equal(disallowedModel.json().error, 'MODEL_NOT_ALLOWED');

  const disallowedApiMode = await app.inject({
    method: 'POST',
    url: '/api/ai/chat',
    payload: { ...validBody, apiMode: 'chat-completions' },
  });
  assert.equal(disallowedApiMode.statusCode, 403);
  assert.equal(disallowedApiMode.json().error, 'API_MODE_NOT_ALLOWED');
});

test('mock Responses stream passes through and audit preview is redacted', async (t) => {
  const auditStore = new AuditStore(null);
  const app = await buildApp({ config: createTestConfig(), auditStore });
  t.after(() => app.close());

  const response = await app.inject({
    method: 'POST',
    url: '/api/ai/chat',
    payload: {
      ...validBody,
      messages: [{ role: 'user', content: 'email me at user@example.com' }],
    },
  });

  assert.equal(response.statusCode, 200);
  assert.match(response.body, /response\.output_text\.delta/);
  assert.match(response.body, /Production AI gateway is ready/);
  const completed = auditStore.recent().find((record) => record.outcome === 'completed');
  assert.ok(completed);
  assert.equal(completed.preview?.includes('user@example.com'), false);
});

test('AI gateway keeps the upstream timeout active for the full stream lifetime', { timeout: 4_000 }, async (t) => {
  const originalFetch = globalThis.fetch;
  let upstreamAbortObserved = false;
  globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"partial"}}]}\n\n'));
        init?.signal?.addEventListener('abort', () => {
          upstreamAbortObserved = true;
          controller.close();
        }, { once: true });
      },
    });
    return new Response(stream, {
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
    });
  }) as typeof fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  const app = await buildApp({
    config: createTestConfig({
      MOCK_LLM: 'false',
      OPENAI_API_KEY: 'server-only-test-key',
      UPSTREAM_TIMEOUT_MS: '1000',
    }),
  });
  t.after(() => app.close());

  const startedAt = Date.now();
  const response = await app.inject({ method: 'POST', url: '/api/ai/chat', payload: validBody });

  assert.equal(response.statusCode, 200);
  assert.equal(upstreamAbortObserved, true);
  assert.ok(Date.now() - startedAt >= 900);
});

test('per-user request policy returns 429', async (t) => {
  const app = await buildApp({
    config: createTestConfig({ AI_REQUESTS_PER_MINUTE: '1' }),
  });
  t.after(() => app.close());

  const first = await app.inject({ method: 'POST', url: '/api/ai/chat', payload: validBody });
  const second = await app.inject({ method: 'POST', url: '/api/ai/chat', payload: validBody });
  assert.equal(first.statusCode, 200);
  assert.equal(second.statusCode, 429);
  assert.equal(second.json().error, 'RATE_LIMITED');
});

test('monitor report accepts batches, deduplicates and redacts payloads', async (t) => {
  const monitorStore = new MonitorEventStore(null);
  const app = await buildApp({ config: createTestConfig(), monitorStore });
  t.after(() => app.close());
  const event = {
    id: 'evt-1',
    type: 'http:error',
    name: 'request failed',
    sessionId: 'session-1',
    timestamp: Date.now(),
    severity: 'error',
    payload: { authorization: 'Bearer secret-token', url: '/api?token=secret' },
  };

  const first = await app.inject({
    method: 'POST',
    url: '/api/monitor/report',
    payload: { events: [event] },
  });
  const duplicate = await app.inject({
    method: 'POST',
    url: '/api/monitor/report',
    payload: { events: [event] },
  });
  assert.equal(first.statusCode, 202);
  assert.equal(first.json().accepted, 1);
  assert.equal(duplicate.json().accepted, 0);
  const stored = await monitorStore.recent('workspace_demo');
  assert.equal(stored.length, 1);
  assert.equal(JSON.stringify(stored[0]).includes('secret-token'), false);
});

test('member sessions can report telemetry but cannot read workspace monitoring data', async (t) => {
  const config = createTestConfig();
  const app = await buildApp({ config });
  t.after(() => app.close());
  const token = await new SignJWT({
    email: 'member@example.com',
    workspaceId: config.bootstrapWorkspaceId,
    role: 'member',
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject('member-user')
    .setIssuedAt()
    .setExpirationTime('5m')
    .setAudience('ai-chat-web')
    .setIssuer('ai-chat-api')
    .sign(new TextEncoder().encode(config.sessionSecret));
  const headers = { cookie: `ai_chat_session=${token}` };
  const event = {
    id: 'member-event-1',
    type: 'session',
    name: 'member telemetry',
    sessionId: 'member-session',
    timestamp: Date.now(),
    severity: 'info',
    payload: {},
  };

  const report = await app.inject({
    method: 'POST',
    url: '/api/monitor/report',
    headers,
    payload: { events: [event] },
  });
  const events = await app.inject({ method: 'GET', url: '/api/monitor/events', headers });
  const summary = await app.inject({ method: 'GET', url: '/api/monitor/summary', headers });

  assert.equal(report.statusCode, 202);
  assert.equal(events.statusCode, 403);
  assert.equal(summary.statusCode, 403);
});

test('knowledge upload is asynchronously indexed and hybrid search returns scoped hits', async (t) => {
  const knowledgeStore = new KnowledgeStore(null);
  const app = await buildApp({ config: createTestConfig(), knowledgeStore });
  t.after(() => app.close());

  const upload = await app.inject({
    method: 'POST',
    url: '/api/knowledge/files',
    payload: {
      name: 'zustand.md',
      size: 80,
      type: 'text/markdown',
      text: 'Zustand selectors provide precise subscriptions. Immutable updates preserve references.',
    },
  });
  assert.equal(upload.statusCode, 202);
  const fileId = upload.json().file.id as string;

  let status = 'processing';
  for (let attempt = 0; attempt < 20 && status === 'processing'; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 5));
    const response = await app.inject({
      method: 'GET',
      url: `/api/knowledge/files/${fileId}/status`,
    });
    status = response.json().file.status;
  }
  assert.equal(status, 'ready');

  const search = await app.inject({
    method: 'POST',
    url: '/api/knowledge/search',
    payload: { query: 'Zustand selector', limit: 4 },
  });
  assert.equal(search.statusCode, 200);
  assert.equal(search.json().hits[0].fileName, 'zustand.md');
});

test('deleting a knowledge file prevents a slow index task from restoring orphan chunks', async () => {
  let releaseEmbedding: (() => void) | undefined;
  let calls = 0;
  const knowledgeStore = new KnowledgeStore(null, {
    async embed() {
      calls += 1;
      if (calls === 1) {
        await new Promise<void>((resolve) => {
          releaseEmbedding = resolve;
        });
      }
      return [1, 0, 0];
    },
  });
  const principal = {
    userId: 'owner-1',
    email: 'owner@example.com',
    workspaceId: 'workspace-race',
    role: 'admin' as const,
  };
  await knowledgeStore.createFile(principal, {
    id: 'slow-file',
    name: 'slow.md',
    size: 20,
    type: 'text/markdown',
  });

  const indexing = knowledgeStore.indexFile(principal.workspaceId, 'slow-file', 'slow embedding content');
  while (!releaseEmbedding) await new Promise((resolve) => setTimeout(resolve, 1));
  await knowledgeStore.deleteFile(principal.workspaceId, 'slow-file');
  releaseEmbedding();
  await indexing;

  assert.deepEqual(await knowledgeStore.listFiles(principal.workspaceId), []);
  assert.deepEqual(await knowledgeStore.search(principal.workspaceId, 'slow embedding', 4), []);
});

test('tool capability is scoped to arguments and cannot be replayed', async (t) => {
  const app = await buildApp({ config: createTestConfig() });
  t.after(() => app.close());

  const authorization = await app.inject({
    method: 'POST',
    url: '/api/tools/authorize',
    payload: { toolName: 'get_current_time', args: {}, userConfirmed: true },
  });
  assert.equal(authorization.statusCode, 200);
  const capability = authorization.json().capability as string;

  const execution = await app.inject({
    method: 'POST',
    url: '/api/tools/execute',
    payload: { capability, args: {} },
  });
  assert.equal(execution.statusCode, 200);
  assert.equal(execution.json().result.success, true);

  const replay = await app.inject({
    method: 'POST',
    url: '/api/tools/execute',
    payload: { capability, args: {} },
  });
  assert.equal(replay.statusCode, 409);
  assert.equal(replay.json().error, 'CAPABILITY_ALREADY_USED');
});

test('local authentication rejects anonymous users and issues an HttpOnly session', async (t) => {
  const app = await buildApp({
    config: createTestConfig({
      AUTH_MODE: 'local',
      BOOTSTRAP_ADMIN_EMAIL: 'owner@example.com',
      BOOTSTRAP_ADMIN_PASSWORD_HASH: bcrypt.hashSync('strong-test-password', 4),
    }),
  });
  t.after(() => app.close());

  const anonymous = await app.inject({ method: 'GET', url: '/api/auth/session' });
  assert.equal(anonymous.statusCode, 401);
  const invalid = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { email: 'owner@example.com', password: 'wrong-password' },
  });
  assert.equal(invalid.statusCode, 401);
  const login = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { email: 'owner@example.com', password: 'strong-test-password' },
  });
  assert.equal(login.statusCode, 200);
  assert.match(String(login.headers['set-cookie']), /HttpOnly/i);
});

test('metrics token and workspace permissions protect operational surfaces', async (t) => {
  const app = await buildApp({
    config: createTestConfig({ METRICS_TOKEN: 'metrics-test-token-long-enough' }),
  });
  t.after(() => app.close());

  await app.inject({ method: 'GET', url: '/health/live' });
  const denied = await app.inject({ method: 'GET', url: '/metrics' });
  assert.equal(denied.statusCode, 401);
  const metrics = await app.inject({
    method: 'GET',
    url: '/metrics',
    headers: { authorization: 'Bearer metrics-test-token-long-enough' },
  });
  assert.equal(metrics.statusCode, 200);
  assert.match(metrics.body, /http_requests_total/);

  const workspace = await app.inject({ method: 'GET', url: '/api/workspaces/current' });
  assert.equal(workspace.statusCode, 200);
  assert.equal(workspace.json().membership.role, 'admin');
  assert.equal(workspace.json().membership.permissions.includes('audit:read'), true);
});
