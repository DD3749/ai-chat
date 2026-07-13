import type { KnowledgeFileMeta, KnowledgeSearchHit } from './knowledgeBase';
import { apiRequest } from './apiClient';

interface ServerKnowledgeFile extends KnowledgeFileMeta {
  status: 'processing' | 'ready' | 'failed';
  error?: string;
}

const wait = (duration: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, duration));

export const knowledgeGateway = {
  async listFiles(): Promise<KnowledgeFileMeta[]> {
    const response = await apiRequest<{ files: ServerKnowledgeFile[] }>('/api/knowledge/files');
    return response.files;
  },

  async upload(file: File): Promise<KnowledgeFileMeta> {
    const text = await file.text();
    const response = await apiRequest<{ file: ServerKnowledgeFile }>('/api/knowledge/files', {
      method: 'POST',
      body: JSON.stringify({
        name: file.name,
        size: file.size,
        type: file.type || 'text/plain',
        text,
      }),
    });

    for (let attempt = 0; attempt < 50; attempt += 1) {
      const status = await apiRequest<{ file: ServerKnowledgeFile }>(
        `/api/knowledge/files/${response.file.id}/status`,
      );
      if (status.file.status === 'ready') return status.file;
      if (status.file.status === 'failed') {
        throw new Error(status.file.error ?? 'KNOWLEDGE_INDEX_FAILED');
      }
      await wait(200);
    }
    throw new Error('KNOWLEDGE_INDEX_TIMEOUT');
  },

  async deleteFile(fileId: string): Promise<void> {
    await apiRequest<void>(`/api/knowledge/files/${fileId}`, { method: 'DELETE' });
  },

  async clear(): Promise<void> {
    await apiRequest<{ deleted: number }>('/api/knowledge/files', { method: 'DELETE' });
  },

  async search(query: string, limit: number): Promise<KnowledgeSearchHit[]> {
    const response = await apiRequest<{ hits: KnowledgeSearchHit[] }>('/api/knowledge/search', {
      method: 'POST',
      body: JSON.stringify({ query, limit }),
    });
    return response.hits;
  },
};
