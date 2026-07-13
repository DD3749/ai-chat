import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { Principal } from '../types';
import { sanitizeUnknown } from './security';

export interface MonitorEventInput {
  id: string;
  type: string;
  name: string;
  sessionId: string;
  timestamp: number;
  severity: 'info' | 'warning' | 'error';
  traceId?: string;
  tags?: Record<string, string>;
  payload: unknown;
}

export interface StoredMonitorEvent extends MonitorEventInput {
  workspaceId: string;
  userId: string;
  receivedAt: number;
}

export interface MonitorSummary {
  total: number;
  errors: number;
  warnings: number;
  activeSessions: number;
  byType: Record<string, number>;
  aiStreams: {
    completed: number;
    failed: number;
    aborted: number;
    averageTtft: number | null;
    averageTtlb: number | null;
  };
}

export class MonitorEventStore {
  private readonly records: StoredMonitorEvent[] = [];
  private readonly ids = new Set<string>();
  private writeQueue = Promise.resolve();
  private loadPromise: Promise<void> | null = null;

  constructor(
    private readonly filePath: string | null,
    private readonly maxInMemory = 10_000,
  ) {}

  async ingest(principal: Principal, events: MonitorEventInput[]): Promise<number> {
    await this.ensureLoaded();
    const accepted: StoredMonitorEvent[] = [];
    for (const event of events) {
      const scopedId = `${principal.workspaceId}:${event.id}`;
      if (this.ids.has(scopedId)) continue;
      this.ids.add(scopedId);
      accepted.push({
        ...event,
        name: String(sanitizeUnknown(event.name)),
        tags: sanitizeUnknown(event.tags) as Record<string, string> | undefined,
        payload: sanitizeUnknown(event.payload),
        workspaceId: principal.workspaceId,
        userId: principal.userId,
        receivedAt: Date.now(),
      });
    }

    if (accepted.length === 0) return 0;
    this.records.push(...accepted);
    if (this.records.length > this.maxInMemory) {
      this.records.splice(0, this.records.length - this.maxInMemory);
    }

    if (this.filePath) {
      const filePath = this.filePath;
      this.writeQueue = this.writeQueue.then(async () => {
        await mkdir(dirname(filePath), { recursive: true });
        await appendFile(
          filePath,
          `${accepted.map((event) => JSON.stringify(event)).join('\n')}\n`,
          'utf8',
        );
      });
      await this.writeQueue;
    }
    return accepted.length;
  }

  async recent(workspaceId: string, limit = 100): Promise<StoredMonitorEvent[]> {
    await this.ensureLoaded();
    return this.records.filter((event) => event.workspaceId === workspaceId).slice(-limit);
  }

  async summary(workspaceId: string): Promise<MonitorSummary> {
    const records = await this.recent(workspaceId, this.maxInMemory);
    const sessions = new Set(records.map((event) => event.sessionId));
    const byType: Record<string, number> = {};
    const ttft: number[] = [];
    const ttlb: number[] = [];
    let completed = 0;
    let failed = 0;
    let aborted = 0;

    for (const event of records) {
      byType[event.type] = (byType[event.type] ?? 0) + 1;
      if (event.type === 'ai_stream:complete') completed += 1;
      if (event.type === 'ai_stream:error') failed += 1;
      if (event.type === 'ai_stream:abort') aborted += 1;
      const payload = event.payload as Record<string, unknown> | null;
      const metric = payload && typeof payload.metric === 'object'
        ? payload.metric as Record<string, unknown>
        : payload;
      if (typeof metric?.ttft === 'number') ttft.push(metric.ttft);
      if (typeof metric?.ttlb === 'number') ttlb.push(metric.ttlb);
    }

    const average = (values: number[]) =>
      values.length === 0
        ? null
        : Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);

    return {
      total: records.length,
      errors: records.filter((event) => event.severity === 'error').length,
      warnings: records.filter((event) => event.severity === 'warning').length,
      activeSessions: sessions.size,
      byType,
      aiStreams: {
        completed,
        failed,
        aborted,
        averageTtft: average(ttft),
        averageTtlb: average(ttlb),
      },
    };
  }

  private ensureLoaded(): Promise<void> {
    if (!this.loadPromise) this.loadPromise = this.load();
    return this.loadPromise;
  }

  private async load(): Promise<void> {
    if (!this.filePath) return;
    try {
      const content = await readFile(this.filePath, 'utf8');
      for (const line of content.split('\n')) {
        if (!line.trim()) continue;
        try {
          const event = JSON.parse(line) as StoredMonitorEvent;
          if (!event.id || !event.workspaceId) continue;
          const scopedId = `${event.workspaceId}:${event.id}`;
          if (this.ids.has(scopedId)) continue;
          this.ids.add(scopedId);
          this.records.push(event);
        } catch {
          // A partially written final line must not block service startup.
        }
      }
      if (this.records.length > this.maxInMemory) {
        this.records.splice(0, this.records.length - this.maxInMemory);
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
}
