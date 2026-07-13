import { create } from 'zustand';
import { isProductionProxyMode } from '../services/apiClient';
import {
  getKnowledgeFileSupportMessage,
  isSupportedKnowledgeFile,
  searchKnowledgeChunks,
  splitKnowledgeText,
  type KnowledgeChunk,
  type KnowledgeFileMeta,
  type KnowledgeSearchHit,
} from '../services/knowledgeBase';
import { knowledgeDbService } from '../services/knowledgeDb';
import { knowledgeGateway } from '../services/knowledgeGateway';

interface KnowledgeState {
  files: KnowledgeFileMeta[];
  chunks: KnowledgeChunk[];
  lastHits: KnowledgeSearchHit[];
  loading: boolean;
  error: string | null;
  loadKnowledgeBase: () => Promise<void>;
  addKnowledgeFile: (file: File) => Promise<void>;
  deleteKnowledgeFile: (fileId: string) => Promise<void>;
  clearKnowledgeBase: () => Promise<void>;
  searchKnowledge: (query: string, limit?: number) => Promise<KnowledgeSearchHit[]>;
  clearLastHits: () => void;
}

export const useKnowledgeStore = create<KnowledgeState>((set, get) => ({
  files: [],
  chunks: [],
  lastHits: [],
  loading: false,
  error: null,

  loadKnowledgeBase: async () => {
    set({ loading: true, error: null });
    try {
      if (isProductionProxyMode()) {
        const files = await knowledgeGateway.listFiles();
        set({ files, chunks: [], lastHits: [] });
      } else {
        const [files, chunks] = await Promise.all([
          knowledgeDbService.getAllFiles(),
          knowledgeDbService.getAllChunks(),
        ]);
        set({ files, chunks, lastHits: [] });
      }
    } catch (error) {
      set({ error: error instanceof Error ? error.message : '知识库加载失败' });
    } finally {
      set({ loading: false });
    }
  },

  addKnowledgeFile: async (file) => {
    set({ loading: true, error: null });
    try {
      if (!isSupportedKnowledgeFile(file)) throw new Error(getKnowledgeFileSupportMessage());

      if (isProductionProxyMode()) {
        const fileMeta = await knowledgeGateway.upload(file);
        set((state) => ({ files: [...state.files, fileMeta] }));
        return;
      }

      const text = await file.text();
      const createdAt = Date.now();
      const fileId = crypto.randomUUID();
      const chunks = splitKnowledgeText(fileId, file.name, text, createdAt);
      if (chunks.length === 0) throw new Error('文件内容为空，无法加入知识库。');

      const fileMeta: KnowledgeFileMeta = {
        id: fileId,
        name: file.name,
        size: file.size,
        type: file.type || 'text/plain',
        chunkCount: chunks.length,
        createdAt,
      };
      await knowledgeDbService.saveFileWithChunks(fileMeta, chunks);
      set((state) => ({
        files: [...state.files, fileMeta],
        chunks: [...state.chunks, ...chunks],
      }));
    } catch (error) {
      const message = error instanceof Error ? error.message : '文件上传失败';
      set({ error: message });
      throw new Error(message);
    } finally {
      set({ loading: false });
    }
  },

  deleteKnowledgeFile: async (fileId) => {
    if (isProductionProxyMode()) await knowledgeGateway.deleteFile(fileId);
    else await knowledgeDbService.deleteFile(fileId);
    set((state) => ({
      files: state.files.filter((file) => file.id !== fileId),
      chunks: state.chunks.filter((chunk) => chunk.fileId !== fileId),
      lastHits: state.lastHits.filter((hit) => hit.fileId !== fileId),
    }));
  },

  clearKnowledgeBase: async () => {
    if (isProductionProxyMode()) await knowledgeGateway.clear();
    else await knowledgeDbService.clear();
    set({ files: [], chunks: [], lastHits: [] });
  },

  searchKnowledge: async (query, limit = 4) => {
    const hits = isProductionProxyMode()
      ? await knowledgeGateway.search(query, limit)
      : searchKnowledgeChunks(get().chunks, query, limit);
    set({ lastHits: hits });
    return hits;
  },

  clearLastHits: () => set({ lastHits: [] }),
}));
