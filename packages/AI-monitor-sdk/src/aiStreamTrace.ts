import {
  abortAIStreamMetric,
  completeAIStreamMetric,
  createAIStreamMetric,
  failAIStreamMetric,
  markAIStreamResponse,
  recordAIStreamChunk,
} from './aiStreamMetrics';
import { aiMonitor } from './core';
import type { AIStreamMetric, AIStreamStartMeta } from './types';

export interface AIStreamTrace {
  traceId: string;
  markResponse: (httpStatus: number) => void;
  recordChunk: (chunk: string | Uint8Array) => void;
  complete: () => AIStreamMetric;
  fail: (error: unknown) => AIStreamMetric;
  abort: () => AIStreamMetric;
  getMetric: () => AIStreamMetric;
}

export function startAIStreamTrace(meta: AIStreamStartMeta): AIStreamTrace {
  let metric = createAIStreamMetric(meta);

  aiMonitor.capture({
    type: 'ai_stream:start',
    name: 'AI stream started',
    traceId: metric.traceId,
    tags: meta.tags,
    payload: metric,
  });

  return {
    traceId: metric.traceId,

    markResponse(httpStatus) {
      metric = markAIStreamResponse(metric, httpStatus);
    },

    recordChunk(chunk) {
      metric = recordAIStreamChunk(metric, chunk);
    },

    complete() {
      metric = completeAIStreamMetric(metric);
      aiMonitor.capture({
        type: 'ai_stream:complete',
        name: 'AI stream completed',
        traceId: metric.traceId,
        tags: meta.tags,
        payload: metric,
      });
      return metric;
    },

    fail(error) {
      const message = error instanceof Error ? error.message : String(error);
      metric = failAIStreamMetric(metric, message);
      aiMonitor.capture({
        type: 'ai_stream:error',
        name: 'AI stream failed',
        severity: 'error',
        traceId: metric.traceId,
        tags: meta.tags,
        payload: metric,
      });
      return metric;
    },

    abort() {
      metric = abortAIStreamMetric(metric);
      aiMonitor.capture({
        type: 'ai_stream:abort',
        name: 'AI stream aborted',
        severity: 'warning',
        traceId: metric.traceId,
        tags: meta.tags,
        payload: metric,
      });
      return metric;
    },

    getMetric() {
      return metric;
    },
  };
}
