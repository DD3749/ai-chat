import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendOpenAIToolCallDeltas,
  collectOpenAIToolCalls,
  appendResponsesToolCallDeltas,
  collectResponsesToolCalls,
  parseOllamaStreamLine,
  parseOpenAIStreamLine,
  parseResponsesStreamLine,
  splitStreamChunk,
  type OpenAIToolCallBuffer,
  type ResponsesToolCallBuffer,
} from '../src/services/streamParser.ts';
import {
  parseToolArguments,
  recoverToolCallsFromText,
  validateToolArguments,
} from '../src/services/toolValidation.ts';
import {
  buildKnowledgeContext,
  searchKnowledgeChunks,
  splitKnowledgeText,
} from '../src/services/knowledgeBase.ts';
import {
  buildMCPToolCallRequest,
  mcpToolToToolDefinition,
} from '../src/services/mcpAdapter.ts';
import {
  completeAIStreamMetric,
  createAIStreamMetric,
  markAIStreamResponse,
  recordAIStreamChunk,
} from '../packages/sky-monitor-sdk/src/aiStreamMetrics.ts';
import { summarizeMonitorSnapshot } from '../packages/sky-monitor-sdk/src/analytics.ts';
import { normalizeFetchRequest, redactUrl, sanitizeHeaders } from '../packages/sky-monitor-sdk/src/httpUtils.ts';
import { SkyMonitorSDK } from '../packages/sky-monitor-sdk/src/core.ts';
import { MonitorTransport } from '../packages/sky-monitor-sdk/src/transport.ts';
import type { ToolDefinition } from '../src/services/toolsRegistry.ts';
import type { MonitorEvent, MonitorSnapshot } from '../packages/sky-monitor-sdk/src/types.ts';

test('monitor SDK owns transport listeners only while initialized', () => {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  let added = 0;
  let removed = 0;
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      addEventListener: () => { added += 1; },
      removeEventListener: () => { removed += 1; },
    },
  });

  try {
    const sdk = new SkyMonitorSDK();
    assert.equal(added, 0);
    sdk.init({ appId: 'lifecycle-test' });
    assert.equal(added, 2);
    sdk.destroy();
    assert.equal(removed, 2);
    sdk.init({ appId: 'lifecycle-test' });
    assert.equal(added, 4);
    sdk.destroy();
    assert.equal(removed, 4);
  } finally {
    if (originalWindow) {
      Object.defineProperty(globalThis, 'window', originalWindow);
    } else {
      delete (globalThis as typeof globalThis & { window?: unknown }).window;
    }
  }
});

test('monitor transport serializes concurrent flushes into full batches', async () => {
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const originalFetch = globalThis.fetch;
  const batchSizes: number[] = [];
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { onLine: true, sendBeacon: () => false },
  });
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { events: MonitorEvent[] };
    batchSizes.push(body.events.length);
    return { ok: true, status: 200 } as Response;
  }) as typeof fetch;

  const transport = new MonitorTransport({
    dsn: 'https://monitor.invalid/report',
    batchSize: 20,
    flushIntervalMs: 60_000,
    maxRetries: 0,
  });

  try {
    for (let index = 0; index < 100; index += 1) {
      await transport.enqueue({
        id: `event-${index}`,
        type: 'custom',
        name: 'batch-test',
        sessionId: 'batch-session',
        timestamp: index,
        severity: 'info',
        payload: { index },
      });
    }
    await transport.flush();

    assert.deepEqual(batchSizes, [20, 20, 20, 20, 20]);
    assert.equal(transport.getQueueSize(), 0);
  } finally {
    transport.dispose();
    globalThis.fetch = originalFetch;
    if (originalNavigator) {
      Object.defineProperty(globalThis, 'navigator', originalNavigator);
    } else {
      delete (globalThis as typeof globalThis & { navigator?: unknown }).navigator;
    }
  }
});

test('splitStreamChunk keeps incomplete stream fragments for next read', () => {
  const first = splitStreamChunk('', 'data: {"a":1}\ndata: {"b"');
  assert.deepEqual(first.lines, ['data: {"a":1}']);
  assert.equal(first.remainder, 'data: {"b"');

  const second = splitStreamChunk(first.remainder, ':2}\n');
  assert.deepEqual(second.lines, ['data: {"b":2}']);
  assert.equal(second.remainder, '');
});

test('parseOpenAIStreamLine collects content and chunked tool calls', () => {
  const contentLine = `data: ${JSON.stringify({
    choices: [{ delta: { content: 'hello' } }],
  })}`;
  const parsedContent = parseOpenAIStreamLine(contentLine);

  assert.equal(parsedContent?.content, 'hello');
  assert.deepEqual(parsedContent?.toolCallDeltas, []);

  const buffer: OpenAIToolCallBuffer = {};
  const firstToolLine = parseOpenAIStreamLine(`data: ${JSON.stringify({
    choices: [{
      delta: {
        tool_calls: [{
          index: 0,
          id: 'call_1',
          function: { name: 'get_weather', arguments: '{"city":' },
        }],
      },
    }],
  })}`);
  const secondToolLine = parseOpenAIStreamLine(`data: ${JSON.stringify({
    choices: [{
      delta: {
        tool_calls: [{
          index: 0,
          function: { arguments: '"北京"}' },
        }],
      },
    }],
  })}`);

  appendOpenAIToolCallDeltas(buffer, firstToolLine?.toolCallDeltas ?? []);
  appendOpenAIToolCallDeltas(buffer, secondToolLine?.toolCallDeltas ?? []);

  assert.deepEqual(collectOpenAIToolCalls(buffer), [{
    id: 'call_1',
    name: 'get_weather',
    arguments: '{"city":"北京"}',
  }]);
});

test('parseOllamaStreamLine normalizes Ollama tool call payloads', () => {
  const line = JSON.stringify({
    message: {
      content: 'checking',
      tool_calls: [{
        function: { name: 'get_current_time', arguments: {} },
      }],
    },
  });

  const parsed = parseOllamaStreamLine(line, () => 'tool_1');
  assert.equal(parsed?.content, 'checking');
  assert.deepEqual(parsed?.toolCalls, [{
    id: 'tool_1',
    name: 'get_current_time',
    arguments: '{}',
  }]);
});

test('parseResponsesStreamLine collects text and function call events', () => {
  const textLine = `data: ${JSON.stringify({
    type: 'response.output_text.delta',
    delta: 'hello',
  })}`;
  const parsedText = parseResponsesStreamLine(textLine);

  assert.equal(parsedText?.content, 'hello');

  const buffer: ResponsesToolCallBuffer = {};
  const addedLine = parseResponsesStreamLine(`data: ${JSON.stringify({
    type: 'response.output_item.added',
    output_index: 0,
    item: {
      id: 'item_1',
      type: 'function_call',
      call_id: 'call_1',
      name: 'get_weather',
    },
  })}`);
  const argsLine = parseResponsesStreamLine(`data: ${JSON.stringify({
    type: 'response.function_call_arguments.delta',
    item_id: 'item_1',
    delta: '{"city":"杭州"}',
  })}`);

  appendResponsesToolCallDeltas(buffer, addedLine?.toolCallDeltas ?? []);
  appendResponsesToolCallDeltas(buffer, argsLine?.toolCallDeltas ?? []);

  assert.deepEqual(collectResponsesToolCalls(buffer), [{
    id: 'call_1',
    name: 'get_weather',
    arguments: '{"city":"杭州"}',
  }]);
});

test('tool argument parsing and schema validation reject unsafe shapes', () => {
  const definitions: ToolDefinition[] = [{
    type: 'function',
    function: {
      name: 'get_weather',
      description: 'Get weather by city.',
      parameters: {
        type: 'object',
        properties: {
          city: { type: 'string', description: 'City name.' },
        },
        required: ['city'],
      },
    },
  }];

  assert.deepEqual(parseToolArguments('{"city":"上海"}'), { city: '上海' });
  assert.deepEqual(parseToolArguments('not json'), {});

  assert.equal(validateToolArguments('get_weather', { city: '上海' }, definitions).ok, true);
  assert.equal(validateToolArguments('get_weather', { city: 123 }, definitions).ok, false);
  assert.equal(validateToolArguments('missing_tool', { city: '上海' }, definitions).ok, false);
});

test('recoverToolCallsFromText extracts JSON objects emitted as plain text', () => {
  const recovered = recoverToolCallsFromText(
    'model leaked {"name":"get_weather","arguments":{"city":"杭州"}} as text',
    () => 'recovered_1',
  );

  assert.deepEqual(recovered, [{
    id: 'recovered_1',
    name: 'get_weather',
    arguments: '{"city":"杭州"}',
  }]);
});

test('knowledge base splits local files and builds retrieval context', () => {
  const chunks = splitKnowledgeText(
    'file_1',
    'agent-guide.md',
    [
      'Zustand selector 可以让组件精准订阅状态。',
      '文件上传后会进入本地知识库，发送问题前进行检索。',
      'Agent Trace 记录检索、模型流式生成和工具权限确认。',
    ].join('\n'),
    1,
    42,
    8,
  );

  assert.ok(chunks.length >= 2);

  const hits = searchKnowledgeChunks(chunks, 'Zustand selector 知识库检索', 3);
  assert.ok(hits.length > 0);
  assert.equal(hits[0].fileName, 'agent-guide.md');

  const context = buildKnowledgeContext(hits);
  assert.match(context, /引用 1/);
  assert.match(context, /agent-guide\.md/);
});

test('mcp adapter converts MCP tools into chat tool definitions', () => {
  const definition = mcpToolToToolDefinition({
    name: 'search_docs',
    description: 'Search private docs.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search query.' },
        limit: { type: 'integer', description: 'Maximum result count.' },
      },
      required: ['query'],
    },
  });

  assert.equal(definition.type, 'function');
  assert.equal(definition.function.name, 'search_docs');
  assert.equal(definition.function.parameters.properties.query.type, 'string');
  assert.equal(definition.function.parameters.properties.limit.type, 'number');
  assert.deepEqual(definition.function.parameters.required, ['query']);

  assert.deepEqual(buildMCPToolCallRequest('search_docs', { query: 'zustand' }, 'call_1'), {
    jsonrpc: '2.0',
    id: 'call_1',
    method: 'tools/call',
    params: {
      name: 'search_docs',
      arguments: { query: 'zustand' },
    },
  });
});

test('ai stream metrics calculate ttft ttlb and stall count', () => {
  let metric = createAIStreamMetric({
    provider: 'openai',
    model: 'gpt-test',
    endpoint: '/responses',
    traceId: 'trace_1',
  }, 1000);

  metric = markAIStreamResponse(metric, 200, 1050);
  metric = recordAIStreamChunk(metric, 'hello', 1120, 300);
  metric = recordAIStreamChunk(metric, ' world', 1600, 300);
  metric = completeAIStreamMetric(metric, 1800);

  assert.equal(metric.traceId, 'trace_1');
  assert.equal(metric.ttft, 120);
  assert.equal(metric.ttlb, 800);
  assert.equal(metric.chunkCount, 2);
  assert.equal(metric.stallCount, 1);
  assert.equal(metric.status, 'completed');
});

test('monitor analytics summarizes ai stream and error risk', () => {
  const snapshot: MonitorSnapshot = {
    sessionId: 'session_1',
    appId: 'ai-chat',
    env: 'test',
    eventCount: 2,
    queueSize: 0,
    recentEvents: [],
    aiStreamEvents: [{
      id: 'evt_1',
      type: 'ai_stream:complete',
      name: 'AI stream completed',
      sessionId: 'session_1',
      timestamp: 1,
      severity: 'info',
      payload: {
        traceId: 'trace_1',
        provider: 'openai',
        model: 'gpt-test',
        endpoint: '/responses',
        startedAt: 0,
        status: 'completed',
        chunkCount: 2,
        byteCount: 10,
        charCount: 10,
        stallCount: 0,
        maxChunkGap: 20,
        ttft: 120,
        ttlb: 900,
      },
    }],
    errorEvents: [],
  };

  const insight = summarizeMonitorSnapshot(snapshot);

  assert.equal(insight.aiStreamCount, 1);
  assert.equal(insight.avgTTFT, 120);
  assert.equal(insight.avgTTLB, 900);
  assert.equal(insight.riskLevel, 'low');
});

test('http monitor utilities redact sensitive urls and headers', () => {
  assert.equal(
    redactUrl('https://example.com/api?token=abc&query=ok'),
    'https://example.com/api?token=%5BREDACTED%5D&query=ok',
  );

  assert.deepEqual(sanitizeHeaders({
    Authorization: 'Bearer secret',
    'Content-Type': 'application/json',
  }), {
    Authorization: '[REDACTED]',
    'Content-Type': 'application/json',
  });

  assert.deepEqual(normalizeFetchRequest('https://api.test/a?api_key=secret', { method: 'post' }), {
    url: 'https://api.test/a?api_key=%5BREDACTED%5D',
    method: 'POST',
  });
});
