import type { AIStreamMetric, MonitorEvent, MonitorSnapshot } from './types';

export interface MonitorInsight {
  eventCount: number;
  errorCount: number;
  aiStreamCount: number;
  avgTTFT: number | null;
  avgTTLB: number | null;
  stallCount: number;
  riskLevel: 'low' | 'medium' | 'high';
  summary: string;
}

export function summarizeMonitorSnapshot(snapshot: MonitorSnapshot): MonitorInsight {
  const streamMetrics: AIStreamMetric[] = [];
  for (const event of snapshot.aiStreamEvents) {
    if (isAIStreamMetric(event.payload) && event.payload.status !== 'running') {
      streamMetrics.push(event.payload);
    }
  }

  const ttfts = streamMetrics
    .map((metric) => metric.ttft)
    .filter((value): value is number => typeof value === 'number');
  const ttlbs = streamMetrics
    .map((metric) => metric.ttlb)
    .filter((value): value is number => typeof value === 'number');
  const stallCount = streamMetrics.reduce((total, metric) => total + metric.stallCount, 0);
  const errorCount = snapshot.errorEvents.length;
  const riskLevel = errorCount > 0 || stallCount >= 3 ? 'high' : stallCount > 0 ? 'medium' : 'low';

  return {
    eventCount: snapshot.eventCount,
    errorCount,
    aiStreamCount: streamMetrics.length,
    avgTTFT: average(ttfts),
    avgTTLB: average(ttlbs),
    stallCount,
    riskLevel,
    summary: buildSummary(errorCount, streamMetrics.length, stallCount, average(ttfts)),
  };
}

export function formatMonitorEventsForLLM(events: MonitorEvent[]): string {
  if (events.length === 0) return 'No monitor events captured yet.';

  return events
    .map((event, index) => {
      const payload = JSON.stringify(event.payload);
      return [
        `[Event ${index + 1}] ${event.type} / ${event.name}`,
        `severity=${event.severity}`,
        `traceId=${event.traceId ?? 'none'}`,
        `payload=${payload.length > 800 ? `${payload.slice(0, 800)}...` : payload}`,
      ].join('\n');
    })
    .join('\n\n');
}

function average(values: number[]): number | null {
  if (values.length === 0) return null;
  return Math.round(values.reduce((total, value) => total + value, 0) / values.length);
}

function buildSummary(
  errorCount: number,
  aiStreamCount: number,
  stallCount: number,
  avgTTFT: number | null,
): string {
  if (errorCount > 0) {
    return `监控发现 ${errorCount} 个错误事件，应优先查看错误堆栈和 Replay 采样。`;
  }
  if (stallCount > 0) {
    return `监控发现 ${stallCount} 次流式卡顿，可结合 TTFT/TTLB 判断模型侧或网络侧瓶颈。`;
  }
  if (aiStreamCount > 0) {
    return `已采集 ${aiStreamCount} 条 AI 流式链路，平均 TTFT ${avgTTFT ?? '-'}ms，当前风险较低。`;
  }
  return '暂未采集到 AI 流式链路，建议先发起一次对话请求。';
}

function isAIStreamMetric(value: unknown): value is AIStreamMetric {
  if (!value || typeof value !== 'object') return false;
  const metric = value as Partial<AIStreamMetric>;
  return typeof metric.traceId === 'string' && typeof metric.chunkCount === 'number';
}
