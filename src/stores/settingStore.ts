import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type { Settings } from '../types';

interface SettingState extends Settings {
  setProvider: (provider: Settings['provider']) => void;
  setModel: (provider: Settings['provider'], model: string) => void;
  setApiKey: (provider: 'openai' | 'deepseek', key: string) => void;
  setBaseUrl: (provider: Settings['provider'], url: string) => void;
  setOpenAIAPIMode: (mode: Settings['apiMode']['openai']) => void;
}

const defaultSettings: Settings = {
  provider: 'ollama',
  models: {
    ollama: 'qwen2.5-coder:7b', // Ollama 默认推荐模型
    openai: 'gpt-4o-mini',
    deepseek: 'deepseek-chat',
  },
  apiKeys: {
    openai: '',
    deepseek: '',
  },
  baseUrl: {
    ollama: '/api/ollama', // 默认通过 Vite 代理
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
      name: 'ai-chat-settings', // 存储在 localStorage 中的 key
      storage: createJSONStorage(() => localStorage), // 设置配置较小，用 localStorage 足够
    }
  )
);
