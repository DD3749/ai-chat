import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import {
  parseOllamaStreamLine,
  parseOpenAIStreamLine,
  parseResponsesStreamLine,
  splitStreamChunk,
} from '../src/services/streamParser.ts';
import {
  completeAIStreamMetric,
  createAIStreamMetric,
  recordAIStreamChunk,
} from '../packages/sky-monitor-sdk/src/aiStreamMetrics.ts';
import { MonitorTransport } from '../packages/sky-monitor-sdk/src/transport.ts';
import type { MonitorEvent } from '../packages/sky-monitor-sdk/src/types.ts';

function parseHalfPacket<T>(line: string, parser: (value: string) => T | null): T[] {
  const splitAt = Math.floor(line.length / 2);
  const first = splitStreamChunk('', line.slice(0, splitAt));
  const second = splitStreamChunk(first.remainder, line.slice(splitAt));
  return [...first.lines, ...second.lines]
    .map(parser)
    .filter((value): value is T => value !== null);
}

function runParserBenchmark() {
  const parserIterations = 20_000;
  let parsedLines = 0;
  const parserStartedAt = performance.now();
  for (let index = 0; index < parserIterations; index += 1) {
    const line = `data: ${JSON.stringify({ choices: [{ delta: { content: `chunk-${index}` } }] })}\n`;
    parsedLines += parseHalfPacket(line, parseOpenAIStreamLine).length;
  }
  const parserDurationMs = performance.now() - parserStartedAt;

  const protocolIterations = 1_000;
  let halfPacketFailures = 0;
  for (let index = 0; index < protocolIterations; index += 1) {
    const openAI = `data: ${JSON.stringify({ choices: [{ delta: { content: `openai-${index}` } }] })}\n`;
    const responses = `data: ${JSON.stringify({ type: 'response.output_text.delta', delta: `responses-${index}` })}\n`;
    const ollama = `${JSON.stringify({ message: { content: `ollama-${index}` } })}\n`;
    if (
      parseHalfPacket(openAI, parseOpenAIStreamLine).length !== 1 ||
      parseHalfPacket(responses, parseResponsesStreamLine).length !== 1 ||
      parseHalfPacket(ollama, parseOllamaStreamLine).length !== 1
    ) {
      halfPacketFailures += 1;
    }
  }

  assert.equal(parsedLines, parserIterations);
  assert.equal(halfPacketFailures, 0);
  return {
    parserIterations,
    parserDurationMs,
    parserIterationsPerSecond: parserIterations / (parserDurationMs / 1_000),
    protocolIterationsPerAdapter: protocolIterations,
    halfPacketFailures,
  };
}

function runAIStreamMetricBenchmark() {
  const chunkCount = 100_000;
  let metric = createAIStreamMetric({
    provider: 'benchmark',
    model: 'benchmark-model',
    endpoint: '/benchmark',
  }, 0);
  const startedAt = performance.now();
  for (let index = 0; index < chunkCount; index += 1) {
    metric = recordAIStreamChunk(metric, 'stream chunk payload', index + 10, 1_200);
  }
  metric = completeAIStreamMetric(metric, chunkCount + 20);
  const durationMs = performance.now() - startedAt;

  assert.equal(metric.chunkCount, chunkCount);
  assert.equal(metric.byteCount, 2_000_000);
  return {
    chunkCount,
    durationMs,
    chunksPerSecond: chunkCount / (durationMs / 1_000),
    byteCount: metric.byteCount,
  };
}

function createEvent(index: number): MonitorEvent {
  return {
    id: `benchmark-${index}`,
    type: 'custom',
    name: 'benchmark-event',
    sessionId: 'benchmark-session',
    timestamp: index,
    severity: 'info',
    payload: { index },
  };
}

async function runTransportBenchmark() {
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
    dsn: 'https://benchmark.invalid/report',
    batchSize: 20,
    flushIntervalMs: 60_000,
    maxRetries: 0,
  });
  const eventCount = 100;
  const startedAt = performance.now();

  try {
    for (let index = 0; index < eventCount; index += 1) {
      await transport.enqueue(createEvent(index));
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

  const durationMs = performance.now() - startedAt;
  return {
    eventCount,
    requestCount: batchSizes.length,
    batchSizes,
    durationMs,
    requestReductionFromPerEventPercent: (1 - batchSizes.length / eventCount) * 100,
  };
}

function artifactSize(name: string) {
  return statSync(new URL(`../packages/sky-monitor-sdk/dist/${name}`, import.meta.url)).size;
}

const report = {
  environment: {
    node: process.version,
    platform: process.platform,
    arch: process.arch,
  },
  parser: runParserBenchmark(),
  aiStreamMetrics: runAIStreamMetricBenchmark(),
  transport: await runTransportBenchmark(),
  sdkArtifacts: {
    esmBytes: artifactSize('index.js'),
    cjsBytes: artifactSize('index.cjs'),
  },
};

console.log(JSON.stringify(report, null, 2));
