import type { AIStreamMetric, AIStreamStartMeta } from './types';

export const DEFAULT_STALL_THRESHOLD = 1200;

function createMetricId(): string {
  const randomUUID = globalThis.crypto?.randomUUID;
  if (randomUUID) return `stream_${randomUUID()}`;
  return `stream_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
}

export function createAIStreamMetric(
  meta: AIStreamStartMeta,
  now = Date.now(),
): AIStreamMetric {
  return {
    traceId: meta.traceId ?? createMetricId(),
    provider: meta.provider,
    model: meta.model,
    endpoint: meta.endpoint,
    startedAt: now,
    status: 'running',
    chunkCount: 0,
    byteCount: 0,
    charCount: 0,
    stallCount: 0,
    maxChunkGap: 0,
  };
}

export function markAIStreamResponse(
  metric: AIStreamMetric,
  httpStatus: number,
  now = Date.now(),
): AIStreamMetric {
  return {
    ...metric,
    httpStatus,
    responseAt: metric.responseAt ?? now,
  };
}

export function recordAIStreamChunk(
  metric: AIStreamMetric,
  chunk: string | Uint8Array,
  now = Date.now(),
  stallThreshold = DEFAULT_STALL_THRESHOLD,
): AIStreamMetric {
  const byteCount = typeof chunk === 'string' ? new TextEncoder().encode(chunk).byteLength : chunk.byteLength;
  const charCount = typeof chunk === 'string' ? chunk.length : 0;
  const previousChunkAt = metric.lastChunkAt ?? metric.responseAt ?? metric.startedAt;
  const gap = Math.max(0, now - previousChunkAt);
  const isStall = metric.chunkCount > 0 && gap >= stallThreshold;

  return {
    ...metric,
    firstTokenAt: metric.firstTokenAt ?? now,
    lastChunkAt: now,
    chunkCount: metric.chunkCount + 1,
    byteCount: metric.byteCount + byteCount,
    charCount: metric.charCount + charCount,
    stallCount: metric.stallCount + (isStall ? 1 : 0),
    maxChunkGap: Math.max(metric.maxChunkGap, gap),
    ttft: metric.firstTokenAt ? metric.ttft : now - metric.startedAt,
  };
}

export function completeAIStreamMetric(
  metric: AIStreamMetric,
  now = Date.now(),
): AIStreamMetric {
  return {
    ...metric,
    status: 'completed',
    completedAt: now,
    ttlb: now - metric.startedAt,
  };
}

export function failAIStreamMetric(
  metric: AIStreamMetric,
  error: string,
  now = Date.now(),
): AIStreamMetric {
  return {
    ...metric,
    status: 'failed',
    error,
    completedAt: now,
    ttlb: now - metric.startedAt,
  };
}

export function abortAIStreamMetric(
  metric: AIStreamMetric,
  now = Date.now(),
): AIStreamMetric {
  return {
    ...metric,
    status: 'aborted',
    completedAt: now,
    ttlb: now - metric.startedAt,
  };
}
