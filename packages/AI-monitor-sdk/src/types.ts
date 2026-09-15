export type MonitorSeverity = 'info' | 'warning' | 'error';

export type MonitorEventType =
  | 'sdk:init'
  | 'session:start'
  | 'error'
  | 'promise:rejection'
  | 'performance'
  | 'http:request'
  | 'http:error'
  | 'route:change'
  | 'replay:interaction'
  | 'replay:mutation'
  | 'replay:segment'
  | 'ai_stream:start'
  | 'ai_stream:complete'
  | 'ai_stream:error'
  | 'ai_stream:abort'
  | 'tool:call'
  | 'custom';

export interface MonitorEvent<TPayload = unknown> {
  id: string;
  type: MonitorEventType | string;
  name: string;
  sessionId: string;
  timestamp: number;
  severity: MonitorSeverity;
  traceId?: string;
  tags?: Record<string, string>;
  payload: TPayload;
}

export interface MonitorCaptureInput<TPayload = unknown> {
  type: MonitorEventType | string;
  name: string;
  severity?: MonitorSeverity;
  traceId?: string;
  tags?: Record<string, string>;
  payload?: TPayload;
}

export interface MonitorPlugin {
  name: string;
  setup: (context: MonitorContext) => void | (() => void);
}

export interface MonitorContext {
  appId: string;
  env: string;
  capture: <TPayload = unknown>(input: MonitorCaptureInput<TPayload>) => void;
  getSessionId: () => string;
  now: () => number;
}

export interface MonitorSDKConfig {
  appId: string;
  env?: string;
  dsn?: string;
  debug?: boolean;
  sampleRate?: number;
  maxEvents?: number;
  batchSize?: number;
  flushIntervalMs?: number;
  maxRetries?: number;
  plugins?: MonitorPlugin[];
}

export interface MonitorSnapshot {
  sessionId: string;
  appId: string;
  env: string;
  eventCount: number;
  queueSize: number;
  recentEvents: MonitorEvent[];
  aiStreamEvents: MonitorEvent[];
  errorEvents: MonitorEvent[];
}

export interface AIStreamMetric {
  traceId: string;
  provider: string;
  model: string;
  endpoint: string;
  startedAt: number;
  responseAt?: number;
  firstTokenAt?: number;
  lastChunkAt?: number;
  completedAt?: number;
  status: 'running' | 'completed' | 'failed' | 'aborted';
  httpStatus?: number;
  chunkCount: number;
  byteCount: number;
  charCount: number;
  stallCount: number;
  maxChunkGap: number;
  ttft?: number;
  ttlb?: number;
  error?: string;
}

export interface AIStreamStartMeta {
  provider: string;
  model: string;
  endpoint: string;
  traceId?: string;
  tags?: Record<string, string>;
}
