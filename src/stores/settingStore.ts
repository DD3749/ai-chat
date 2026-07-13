import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { Settings } from '../types';

interface SettingState extends Settings {
  setConnectionMode: (mode: Settings['connectionMode']) => void;
  setProductionApiUrl: (url: string) => void;
  setProvider: (provider: Settings['provider']) => void;
  setModel: (provider: Settings['provider'], model: string) => void;
  setApiKey: (provider: 'openai' | 'deepseek', key: string) => void;
  setBaseUrl: (provider: Settings['provider'], url: string) => void;
  setOpenAIAPIMode: (mode: Settings['apiMode']['openai']) => void;
}

const defaultSettings: Settings = {
  connectionMode: 'production-proxy',
  productionApiUrl: '',
  provider: 'ollama',
  models: {
    ollama: 'qwen2.5-coder:7b',
    openai: 'gpt-4o-mini',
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
    openai: 'chat-completions',
  },
};

export const useSettingStore = create<SettingState>()(
  persist(
    (set) => ({
      ...defaultSettings,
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
    }),
    {
      name: 'ai-chat-settings',
      version: 2,
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        connectionMode: state.connectionMode,
        productionApiUrl: state.productionApiUrl,
        provider: state.provider,
        models: state.models,
        baseUrl: state.baseUrl,
        apiMode: state.apiMode,
      }),
      migrate: (persistedState) => {
        const state = (persistedState ?? {}) as Partial<Settings>;
        return {
          ...defaultSettings,
          ...state,
          apiKeys: { ...defaultSettings.apiKeys },
          connectionMode: 'production-proxy' as const,
        };
      },
    },
  ),
);
