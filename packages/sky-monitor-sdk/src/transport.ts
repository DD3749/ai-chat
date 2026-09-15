import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { MonitorEvent } from './types';

interface MonitorQueueDB extends DBSchema {
  events: {
    key: string;
    value: MonitorEvent;
    indexes: { 'by-time': number };
  };
}

export interface MonitorTransportOptions {
  dsn?: string;
  batchSize?: number;
  flushIntervalMs?: number;
  maxRetries?: number;
}

const DB_NAME = 'sky-monitor-queue-db';
const DB_VERSION = 1;
let dbPromise: Promise<IDBPDatabase<MonitorQueueDB>> | null = null;

function canUseIndexedDB() {
  return typeof indexedDB !== 'undefined';
}

function initQueueDB() {
  if (!canUseIndexedDB()) return null;
  if (!dbPromise) {
    dbPromise = openDB<MonitorQueueDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('events')) {
          const store = db.createObjectStore('events', { keyPath: 'id' });
          store.createIndex('by-time', 'timestamp');
        }
      },
    });
  }
  return dbPromise;
}

const sleep = (duration: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, duration));

function boundedInteger(
  value: number | undefined,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  return Math.min(maximum, Math.max(minimum, Math.floor(value)));
}

export class MonitorTransport {
  private readonly dsn?: string;
  private readonly batchSize: number;
  private readonly flushIntervalMs: number;
  private readonly maxRetries: number;
  private readonly memoryQueue: MonitorEvent[] = [];
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private flushInFlight: Promise<void> | null = null;
  private flushPending = false;
  private forceFlushPending = false;
  private disposed = false;

  constructor(options: MonitorTransportOptions = {}) {
    this.dsn = options.dsn;
    this.batchSize = boundedInteger(options.batchSize, 20, 1, 100);
    this.flushIntervalMs = boundedInteger(options.flushIntervalMs, 3_000, 250, 60_000);
    this.maxRetries = boundedInteger(options.maxRetries, 3, 0, 10);

    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.handleOnline);
      window.addEventListener('pagehide', this.handlePageHide);
    }
  }

  getQueueSize(): number {
    return this.memoryQueue.length;
  }

  async enqueue(event: MonitorEvent): Promise<void> {
    if (this.disposed) return;
    this.pushMemory(event);

    if (!this.dsn) return;
    await this.persist(event);

    if (this.memoryQueue.length >= this.batchSize) {
      void this.requestFlush(false);
      return;
    }
    this.scheduleFlush();
  }

  async flush(): Promise<void> {
    return this.requestFlush(true);
  }

  private requestFlush(forcePartialBatch: boolean): Promise<void> {
    if (!this.dsn || this.disposed) return Promise.resolve();
    this.clearFlushTimer();
    this.flushPending = true;
    this.forceFlushPending ||= forcePartialBatch;

    if (!this.flushInFlight) {
      this.flushInFlight = this.drainFlushRequests().finally(() => {
        this.flushInFlight = null;
        if (this.memoryQueue.length > 0 && !this.disposed) this.scheduleFlush();
      });
    }
    return this.flushInFlight;
  }

  private async drainFlushRequests(): Promise<void> {
    while (this.flushPending && !this.disposed) {
      const forcePartialBatch = this.forceFlushPending;
      this.flushPending = false;
      this.forceFlushPending = false;

      const sent = await this.performFlush(forcePartialBatch);
      if (!sent) return;
      if (this.memoryQueue.length >= this.batchSize) this.flushPending = true;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.clearFlushTimer();
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.handleOnline);
      window.removeEventListener('pagehide', this.handlePageHide);
    }
    this.flushWithBeacon();
  }

  private readonly handleOnline = () => {
    void this.flush();
  };

  private readonly handlePageHide = () => {
    this.flushWithBeacon();
  };

  private scheduleFlush(): void {
    if (this.flushTimer || this.disposed) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      void this.flush();
    }, this.flushIntervalMs);
  }

  private clearFlushTimer(): void {
    if (!this.flushTimer) return;
    clearTimeout(this.flushTimer);
    this.flushTimer = null;
  }

  private async performFlush(forcePartialBatch: boolean): Promise<boolean> {
    const persisted = await this.readPersisted();
    const unique = new Map<string, MonitorEvent>();
    for (const event of [...persisted, ...this.memoryQueue]) unique.set(event.id, event);
    const events = [...unique.values()].sort((a, b) => a.timestamp - b.timestamp);
    const sendCount = forcePartialBatch
      ? events.length
      : Math.floor(events.length / this.batchSize) * this.batchSize;

    for (let cursor = 0; cursor < sendCount; cursor += this.batchSize) {
      const batch = events.slice(cursor, Math.min(cursor + this.batchSize, sendCount));
      const sent = await this.sendWithRetry(batch);
      if (!sent) return false;
      await this.markDelivered(batch);
    }
    return true;
  }

  private async sendWithRetry(events: MonitorEvent[]): Promise<boolean> {
    for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
      if (await this.tryFetch(events)) return true;
      if (attempt < this.maxRetries) {
        const backoff = Math.min(8_000, 300 * 2 ** attempt) + Math.round(Math.random() * 150);
        await sleep(backoff);
      }
    }
    return false;
  }

  private async tryFetch(events: MonitorEvent[]): Promise<boolean> {
    if (!this.dsn || typeof fetch === 'undefined') return false;
    try {
      const response = await fetch(this.dsn, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ events }),
        keepalive: true,
      });
      return response.ok;
    } catch {
      return false;
    }
  }

  private flushWithBeacon(): void {
    if (
      !this.dsn ||
      this.memoryQueue.length === 0 ||
      typeof navigator === 'undefined' ||
      !navigator.sendBeacon
    ) {
      return;
    }

    const batch = this.memoryQueue.slice(0, this.batchSize);
    navigator.sendBeacon(
      this.dsn,
      new Blob([JSON.stringify({ events: batch })], { type: 'application/json' }),
    );
    // Beacon only confirms browser queueing, not server delivery. Keep the
    // persisted copy for retry; the report server deduplicates by event id.
  }

  private pushMemory(event: MonitorEvent): void {
    if (this.memoryQueue.some((queued) => queued.id === event.id)) return;
    this.memoryQueue.push(event);
    if (this.memoryQueue.length > 500) this.memoryQueue.shift();
  }

  private async markDelivered(events: MonitorEvent[]): Promise<void> {
    const ids = new Set(events.map((event) => event.id));
    for (let index = this.memoryQueue.length - 1; index >= 0; index -= 1) {
      if (ids.has(this.memoryQueue[index].id)) this.memoryQueue.splice(index, 1);
    }
    await this.removePersisted([...ids]);
  }

  private async persist(event: MonitorEvent): Promise<void> {
    const db = await initQueueDB();
    if (!db) return;
    await db.put('events', event);
  }

  private async readPersisted(): Promise<MonitorEvent[]> {
    const db = await initQueueDB();
    if (!db) return [];
    const tx = db.transaction('events', 'readonly');
    const all = await tx.objectStore('events').index('by-time').getAll();
    await tx.done;
    return all;
  }

  private async removePersisted(ids: string[]): Promise<void> {
    const db = await initQueueDB();
    if (!db || ids.length === 0) return;
    const tx = db.transaction('events', 'readwrite');
    await Promise.all(ids.map((id) => tx.store.delete(id)));
    await tx.done;
  }
}
