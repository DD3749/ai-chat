export type Role = 'user' | 'assistant' | 'system' | 'tool';

export interface ToolCall {
  id: string;
  name: string;
  arguments: string; // JSON string
}

export interface Message {
  id: string;
  role: Role;
  content: string;
  name?: string; // 对于 role === 'tool' 时，需要传递 tool_call_id
  tool_calls?: ToolCall[];
  createdAt: number;
}

export interface Conversation {
  id: string;
  title: string;
  messages: Message[];
  createdAt: number;
  updatedAt: number;
}

export type AIProvider = 'ollama' | 'openai' | 'deepseek';
export type OpenAIAPIMode = 'chat-completions' | 'responses';
export type ConnectionMode = 'local-direct' | 'production-proxy';

export interface AIModel {
  id: string;
  name: string;
  provider: AIProvider;
}

export interface AIProviderRuntimeOption {
  available: boolean;
  models: string[];
  defaultModel: string;
}

export interface AIProviderCatalog {
  revision: string;
  mockLlm: boolean;
  defaultProvider: AIProvider;
  openaiApiMode: OpenAIAPIMode;
  providers: Record<AIProvider, AIProviderRuntimeOption>;
}

export interface Settings {
  connectionMode: ConnectionMode;
  productionApiUrl: string;
  provider: AIProvider;
  models: {
    ollama: string;
    openai: string;
    deepseek: string;
  };
  apiKeys: {
    openai: string;
    deepseek: string;
  };
  baseUrl: {
    ollama: string;
    openai: string;
    deepseek: string;
  };
  apiMode: {
    openai: OpenAIAPIMode;
  };
}
