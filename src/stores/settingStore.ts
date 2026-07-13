import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { AIProvider, AIProviderCatalog, Settings } from '../types';

type CatalogStatus = 'idle' | 'loading' | 'ready' | 'error';

const providerIds: AIProvider[] = ['openai', 'deepseek', 'ollama'];
let catalogRequestSequence = 0;

interface SettingState extends Settings {
  runtimeCatalog: AIProviderCatalog | null;
  runtimeConfigRevision: string | null;
  catalogStatus: CatalogStatus;
  catalogError: string | null;
  setConnectionMode: (mode: Settings['connectionMode']) => void;
  setProductionApiUrl: (url: string) => void;
  setProvider: (provider: Settings['provider']) => void;
  setModel: (provider: Settings['provider'], model: string) => void;
  setApiKey: (provider: 'openai' | 'deepseek', key: string) => void;
  setBaseUrl: (provider: Settings['provider'], url: string) => void;
  setOpenAIAPIMode: (mode: Settings['apiMode']['openai']) => void;
  syncRuntimeCatalog: () => Promise<void>;
  clearRuntimeCatalog: () => void;
}

const defaultSettings: Settings = {
  connectionMode: 'production-proxy',
  productionApiUrl: '',
  provider: 'openai',
  models: {
    ollama: 'qwen2.5-coder:7b',
    openai: 'gpt-5.6',
    deepseek: 'deepseek-chat',
  },
  apiKeys: {
    openai: '',
    deepseek: '',
  },
  baseUrl: {
    ollama: '/api/ollama',
    openai: 'https://api.openai.com/v1',
    deepseek: 'https://api.deepseek.com/v1',
  },
  apiMode: {
    openai: 'responses',
  },
};

export const useSettingStore = create<SettingState>()(
  persist(
    (set, get) => ({
      ...defaultSettings,
      runtimeCatalog: null,
      runtimeConfigRevision: null,
      catalogStatus: 'idle',
      catalogError: null,
      setConnectionMode: (connectionMode) => set({ connectionMode }),
      setProductionApiUrl: (productionApiUrl) => set({ productionApiUrl }),
      setProvider: (provider) => set({ provider }),
      setModel: (provider, model) =>
        set((state) => ({ models: { ...state.models, [provider]: model } })),
      setApiKey: (provider, key) =>
        set((state) => ({ apiKeys: { ...state.apiKeys, [provider]: key } })),
      setBaseUrl: (provider, url) =>
        set((state) => ({ baseUrl: { ...state.baseUrl, [provider]: url } })),
      setOpenAIAPIMode: (mode) =>
        set((state) => ({ apiMode: { ...state.apiMode, openai: mode } })),
      syncRuntimeCatalog: async () => {
        const requestId = ++catalogRequestSequence;
        const apiRoot = get().productionApiUrl.trim().replace(/\/$/, '');
        set({ catalogStatus: 'loading', catalogError: null });

        try {
          const response = await fetch(`${apiRoot}/api/ai/catalog`, {
            credentials: 'include',
          });
          if (!response.ok) {
            const payload = await response.json().catch(() => null) as { error?: string } | null;
            throw new Error(payload?.error ?? `CATALOG_REQUEST_FAILED_${response.status}`);
          }
          const catalog = await response.json() as AIProviderCatalog;
          if (requestId !== catalogRequestSequence) return;

          set((state) => {
            const catalogChanged = state.runtimeConfigRevision !== catalog.revision;
            const models = { ...state.models };
            for (const provider of providerIds) {
              const option = catalog.providers[provider];
              if (
                option.models.length > 0 &&
                (catalogChanged || !option.models.includes(models[provider]))
              ) {
                models[provider] = option.defaultModel;
              }
            }

            const selectedOption = catalog.providers[state.provider];
            const provider = catalogChanged || !selectedOption.available
              ? catalog.defaultProvider
              : state.provider;

            return {
              runtimeCatalog: catalog,
              runtimeConfigRevision: catalog.revision,
              catalogStatus: 'ready',
              catalogError: null,
              provider,
              models,
              apiMode: { ...state.apiMode, openai: catalog.openaiApiMode },
            };
          });
        } catch (error) {
          if (requestId !== catalogRequestSequence) return;
          set({
            runtimeCatalog: null,
            catalogStatus: 'error',
            catalogError: error instanceof Error ? error.message : 'MODEL_CATALOG_SYNC_FAILED',
          });
        }
      },
      clearRuntimeCatalog: () => {
        catalogRequestSequence += 1;
        set({ runtimeCatalog: null, catalogStatus: 'idle', catalogError: null });
      },
    }),
    {
      name: 'ai-chat-settings',
      version: 3,
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        connectionMode: state.connectionMode,
        productionApiUrl: state.productionApiUrl,
        provider: state.provider,
        models: state.models,
        baseUrl: state.baseUrl,
        apiMode: state.apiMode,
        runtimeConfigRevision: state.runtimeConfigRevision,
      }),
      migrate: (persistedState) => {
        const state = (persistedState ?? {}) as Partial<Settings> & {
          runtimeConfigRevision?: string | null;
        };
        return {
          ...defaultSettings,
          ...state,
          apiKeys: { ...defaultSettings.apiKeys },
          connectionMode: 'production-proxy' as const,
          runtimeConfigRevision: state.runtimeConfigRevision ?? null,
        };
      },
    },
  ),
);
