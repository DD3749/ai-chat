import { appendFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { redactSensitiveText } from './security';

export interface AuditRecord {
  id: string;
  traceId: string;
  timestamp: number;
  action: string;
  outcome: 'allowed' | 'denied' | 'failed' | 'completed' | 'aborted';
  userId?: string;
  workspaceId?: string;
  provider?: string;
  model?: string;
  promptTokens?: number;
  durationMs?: number;
  statusCode?: number;
  preview?: string;
  detail?: string;
}

export class AuditStore {
  private readonly records: AuditRecord[] = [];
  private writeQueue = Promise.resolve();

  constructor(
    private readonly filePath: string | null,
    private readonly maxInMemory = 10_000,
  ) {}

  async write(record: AuditRecord): Promise<void> {
    const safeRecord: AuditRecord = {
      ...record,
      preview: record.preview ? redactSensitiveText(record.preview) : undefined,
      detail: record.detail ? redactSensitiveText(record.detail) : undefined,
    };
    this.records.push(safeRecord);
    if (this.records.length > this.maxInMemory) {
      this.records.splice(0, this.records.length - this.maxInMemory);
    }

    if (!this.filePath) return;

    this.writeQueue = this.writeQueue.then(async () => {
      await mkdir(dirname(this.filePath as string), { recursive: true });
      await appendFile(this.filePath as string, `${JSON.stringify(safeRecord)}\n`, 'utf8');
    });
    await this.writeQueue;
  }

  recent(limit = 100): AuditRecord[] {
    return this.records.slice(-limit);
  }
}
