import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { MonitorEvent } from './types';

interface MonitorQueueDB extends DBSchema {
  events: {
    key: string;
    value: MonitorEvent;
    indexes: { 'by-time': number };
  };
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

export class MonitorTransport {
  private readonly dsn?: string;
  private readonly memoryQueue: MonitorEvent[] = [];

  constructor(dsn?: string) {
    this.dsn = dsn;
  }

  getQueueSize(): number {
    return this.memoryQueue.length;
  }

  async enqueue(event: MonitorEvent): Promise<void> {
    if (!this.dsn) {
      this.pushMemory(event);
      return;
    }

    const sent = this.trySendBeacon(event) || await this.tryFetch(event);
    if (!sent) {
      this.pushMemory(event);
      await this.persist(event);
    }
  }

  async flush(): Promise<void> {
    if (!this.dsn) return;
    const queued = await this.readPersisted();

    for (const event of [...queued, ...this.memoryQueue]) {
      const sent = this.trySendBeacon(event) || await this.tryFetch(event);
      if (sent) {
        await this.removePersisted(event.id);
        const index = this.memoryQueue.findIndex((item) => item.id === event.id);
        if (index >= 0) this.memoryQueue.splice(index, 1);
      }
    }
  }

  private pushMemory(event: MonitorEvent) {
    this.memoryQueue.push(event);
    if (this.memoryQueue.length > 100) this.memoryQueue.shift();
  }

  private trySendBeacon(event: MonitorEvent): boolean {
    if (!this.dsn || typeof navigator === 'undefined' || !navigator.sendBeacon) return false;
    const body = JSON.stringify(event);
    return navigator.sendBeacon(this.dsn, new Blob([body], { type: 'application/json' }));
  }

  private async tryFetch(event: MonitorEvent): Promise<boolean> {
    if (!this.dsn || typeof fetch === 'undefined') return false;
    try {
      const response = await fetch(this.dsn, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(event),
        keepalive: true,
      });
      return response.ok;
    } catch {
      return false;
    }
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

  private async removePersisted(id: string): Promise<void> {
    const db = await initQueueDB();
    if (!db) return;
    await db.delete('events', id);
  }
}
