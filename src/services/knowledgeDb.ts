import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { KnowledgeChunk, KnowledgeFileMeta } from './knowledgeBase';

interface KnowledgeDB extends DBSchema {
  files: {
    key: string;
    value: KnowledgeFileMeta;
  };
  chunks: {
    key: string;
    value: KnowledgeChunk;
    indexes: { 'by-file': string };
  };
}

const DB_NAME = 'ai-chat-knowledge-db';
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<KnowledgeDB>> | null = null;

function initKnowledgeDB() {
  if (!dbPromise) {
    dbPromise = openDB<KnowledgeDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('files')) {
          db.createObjectStore('files', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('chunks')) {
          const chunkStore = db.createObjectStore('chunks', { keyPath: 'id' });
          chunkStore.createIndex('by-file', 'fileId');
        }
      },
    });
  }
  return dbPromise;
}

export const knowledgeDbService = {
  async getAllFiles(): Promise<KnowledgeFileMeta[]> {
    const db = await initKnowledgeDB();
    return db.getAll('files');
  },

  async getAllChunks(): Promise<KnowledgeChunk[]> {
    const db = await initKnowledgeDB();
    return db.getAll('chunks');
  },

  async saveFileWithChunks(file: KnowledgeFileMeta, chunks: KnowledgeChunk[]): Promise<void> {
    const db = await initKnowledgeDB();
    const tx = db.transaction(['files', 'chunks'], 'readwrite');
    await tx.objectStore('files').put(file);
    for (const chunk of chunks) {
      await tx.objectStore('chunks').put(chunk);
    }
    await tx.done;
  },

  async deleteFile(fileId: string): Promise<void> {
    const db = await initKnowledgeDB();
    const tx = db.transaction(['files', 'chunks'], 'readwrite');
    await tx.objectStore('files').delete(fileId);

    const chunkIndex = tx.objectStore('chunks').index('by-file');
    let cursor = await chunkIndex.openCursor(fileId);
    while (cursor) {
      await cursor.delete();
      cursor = await cursor.continue();
    }

    await tx.done;
  },

  async clear(): Promise<void> {
    const db = await initKnowledgeDB();
    const tx = db.transaction(['files', 'chunks'], 'readwrite');
    await tx.objectStore('files').clear();
    await tx.objectStore('chunks').clear();
    await tx.done;
  },
};
