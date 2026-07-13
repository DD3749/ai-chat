import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { Principal } from '../types';

export type KnowledgeFileStatus = 'processing' | 'ready' | 'failed';

export interface KnowledgeFileRecord {
  id: string;
  workspaceId: string;
  ownerId: string;
  name: string;
  size: number;
  type: string;
  status: KnowledgeFileStatus;
  chunkCount: number;
  createdAt: number;
  updatedAt: number;
  error?: string;
}

export interface KnowledgeChunkRecord {
  id: string;
  workspaceId: string;
  fileId: string;
  fileName: string;
  index: number;
  text: string;
  terms: string[];
  embedding: number[];
  createdAt: number;
}

export interface KnowledgeSearchHit {
  id: string;
  fileId: string;
  fileName: string;
  index: number;
  text: string;
  createdAt: number;
  score: number;
  matchedTerms: string[];
  signals: {
    lexical: number;
    semantic: number;
  };
}

interface PersistedKnowledgeState {
  version: 1;
  files: KnowledgeFileRecord[];
  chunks: KnowledgeChunkRecord[];
}

export interface EmbeddingAdapter {
  embed(text: string): Promise<number[]>;
}

const EMBEDDING_DIMENSIONS = 64;

export class LocalHashEmbeddingAdapter implements EmbeddingAdapter {
  async embed(text: string): Promise<number[]> {
    const vector = new Array<number>(EMBEDDING_DIMENSIONS).fill(0);
    for (const term of tokenize(text)) {
      let hash = 2166136261;
      for (let index = 0; index < term.length; index += 1) {
        hash ^= term.charCodeAt(index);
        hash = Math.imul(hash, 16777619);
      }
      const bucket = Math.abs(hash) % EMBEDDING_DIMENSIONS;
      vector[bucket] += hash % 2 === 0 ? 1 : -1;
    }
    return normalizeVector(vector);
  }
}

const stopWords = new Set([
  'the', 'and', 'for', 'with', 'this', 'that', 'what', 'why', 'how', 'are', 'is',
  'to', 'of', 'in', 'on', 'a', 'an', '请', '帮我', '什么', '怎么', '如何', '这个',
]);

export function tokenize(text: string): string[] {
  const normalized = text.toLowerCase();
  const ascii = normalized.match(/[a-z0-9_.$/-]{2,}/g) ?? [];
  const cjkSequences = normalized.match(/[\u4e00-\u9fff]{2,}/g) ?? [];
  const cjkBigrams = cjkSequences.flatMap((sequence) => {
    const terms: string[] = [];
    for (let index = 0; index < sequence.length - 1; index += 1) {
      terms.push(sequence.slice(index, index + 2));
    }
    return terms;
  });
  return [...new Set([...ascii, ...cjkSequences, ...cjkBigrams])]
    .filter((term) => term.length > 1 && !stopWords.has(term));
}

export function splitText(text: string, chunkSize = 900, overlap = 120): string[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];
  const chunks: string[] = [];
  let cursor = 0;
  while (cursor < normalized.length) {
    const hardEnd = Math.min(cursor + chunkSize, normalized.length);
    const paragraphEnd = normalized.lastIndexOf('\n', hardEnd);
    const end = paragraphEnd > cursor + chunkSize * 0.55 ? paragraphEnd : hardEnd;
    const chunk = normalized.slice(cursor, end).trim();
    if (chunk) chunks.push(chunk);
    if (end >= normalized.length) break;
    cursor = Math.max(cursor + 1, end - overlap);
  }
  return chunks;
}

function normalizeVector(vector: number[]): number[] {
  const magnitude = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
  return magnitude === 0 ? vector : vector.map((value) => value / magnitude);
}

function cosine(left: number[], right: number[]): number {
  const length = Math.min(left.length, right.length);
  let score = 0;
  for (let index = 0; index < length; index += 1) score += left[index] * right[index];
  return score;
}

export class KnowledgeStore {
  private files: KnowledgeFileRecord[] = [];
  private chunks: KnowledgeChunkRecord[] = [];
  private loadPromise: Promise<void> | null = null;
  private writeQueue = Promise.resolve();

  constructor(
    private readonly filePath: string | null,
    private readonly embeddingAdapter: EmbeddingAdapter = new LocalHashEmbeddingAdapter(),
  ) {}

  async listFiles(workspaceId: string): Promise<KnowledgeFileRecord[]> {
    await this.ensureLoaded();
    return this.files
      .filter((file) => file.workspaceId === workspaceId)
      .sort((left, right) => right.createdAt - left.createdAt);
  }

  async getFile(workspaceId: string, fileId: string): Promise<KnowledgeFileRecord | null> {
    await this.ensureLoaded();
    return this.files.find((file) => file.workspaceId === workspaceId && file.id === fileId) ?? null;
  }

  async createFile(
    principal: Principal,
    input: { id: string; name: string; size: number; type: string },
  ): Promise<KnowledgeFileRecord> {
    await this.ensureLoaded();
    const now = Date.now();
    const file: KnowledgeFileRecord = {
      id: input.id,
      workspaceId: principal.workspaceId,
      ownerId: principal.userId,
      name: input.name,
      size: input.size,
      type: input.type,
      status: 'processing',
      chunkCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    this.files.push(file);
    await this.persist();
    return file;
  }

  async indexFile(workspaceId: string, fileId: string, text: string): Promise<void> {
    await this.ensureLoaded();
    const file = this.files.find((item) => item.workspaceId === workspaceId && item.id === fileId);
    if (!file) return;

    try {
      const pieces = splitText(text);
      if (pieces.length === 0) throw new Error('File content is empty.');
      const createdAt = Date.now();
      const indexed: KnowledgeChunkRecord[] = [];
      for (let index = 0; index < pieces.length; index += 1) {
        const chunkText = pieces[index];
        indexed.push({
          id: `${fileId}-${index}`,
          workspaceId,
          fileId,
          fileName: file.name,
          index,
          text: chunkText,
          terms: tokenize(chunkText),
          embedding: await this.embeddingAdapter.embed(chunkText),
          createdAt,
        });
      }

      const currentFile = this.files.find(
        (item) => item.workspaceId === workspaceId && item.id === fileId,
      );
      if (currentFile !== file) return;

      this.chunks = this.chunks.filter((chunk) => chunk.fileId !== fileId);
      this.chunks.push(...indexed);
      file.status = 'ready';
      file.chunkCount = indexed.length;
      file.updatedAt = Date.now();
      delete file.error;
    } catch {
      file.status = 'failed';
      file.error = 'Indexing failed.';
      file.updatedAt = Date.now();
    }
    await this.persist();
  }

  async deleteFile(workspaceId: string, fileId: string): Promise<boolean> {
    await this.ensureLoaded();
    const before = this.files.length;
    this.files = this.files.filter((file) => !(file.workspaceId === workspaceId && file.id === fileId));
    if (before === this.files.length) return false;
    this.chunks = this.chunks.filter((chunk) => !(chunk.workspaceId === workspaceId && chunk.fileId === fileId));
    await this.persist();
    return true;
  }

  async clear(workspaceId: string): Promise<number> {
    await this.ensureLoaded();
    const count = this.files.filter((file) => file.workspaceId === workspaceId).length;
    this.files = this.files.filter((file) => file.workspaceId !== workspaceId);
    this.chunks = this.chunks.filter((chunk) => chunk.workspaceId !== workspaceId);
    await this.persist();
    return count;
  }

  async search(workspaceId: string, query: string, limit: number): Promise<KnowledgeSearchHit[]> {
    await this.ensureLoaded();
    const queryTerms = tokenize(query);
    if (queryTerms.length === 0) return [];
    const queryEmbedding = await this.embeddingAdapter.embed(query);

    return this.chunks
      .filter((chunk) => chunk.workspaceId === workspaceId)
      .map((chunk): KnowledgeSearchHit => {
        const matchedTerms = queryTerms.filter((term) => chunk.terms.includes(term));
        const lexical = matchedTerms.reduce((score, term) => {
          const occurrences = chunk.text.toLowerCase().split(term).length - 1;
          return score + 2 + Math.min(occurrences, 5);
        }, 0);
        const semantic = Math.max(0, cosine(queryEmbedding, chunk.embedding));
        return {
          id: chunk.id,
          fileId: chunk.fileId,
          fileName: chunk.fileName,
          index: chunk.index,
          text: chunk.text,
          createdAt: chunk.createdAt,
          score: Number((lexical + semantic * 4).toFixed(4)),
          matchedTerms,
          signals: {
            lexical,
            semantic: Number(semantic.toFixed(4)),
          },
        };
      })
      .filter((hit) => hit.signals.lexical > 0 || hit.signals.semantic >= 0.2)
      .sort((left, right) => right.score - left.score)
      .slice(0, limit);
  }

  private ensureLoaded(): Promise<void> {
    if (!this.loadPromise) this.loadPromise = this.load();
    return this.loadPromise;
  }

  private async load(): Promise<void> {
    if (!this.filePath) return;
    try {
      const state = JSON.parse(await readFile(this.filePath, 'utf8')) as PersistedKnowledgeState;
      if (state.version === 1 && Array.isArray(state.files) && Array.isArray(state.chunks)) {
        this.files = state.files;
        this.chunks = state.chunks;
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }

  private async persist(): Promise<void> {
    if (!this.filePath) return;
    const filePath = this.filePath;
    const snapshot: PersistedKnowledgeState = {
      version: 1,
      files: this.files,
      chunks: this.chunks,
    };
    this.writeQueue = this.writeQueue.then(async () => {
      await mkdir(dirname(filePath), { recursive: true });
      const temporaryPath = `${filePath}.${process.pid}.tmp`;
      await writeFile(temporaryPath, JSON.stringify(snapshot), 'utf8');
      await rename(temporaryPath, filePath);
    });
    await this.writeQueue;
  }
}
