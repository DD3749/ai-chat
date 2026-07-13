import { create } from 'zustand';
import type { Conversation, Message, ToolCall } from '../types';
import { dbService } from '../services/db';

const syncChannel = new BroadcastChannel('ai_chat_sync');

interface ChatState {
  conversations: Conversation[];
  activeId: string | null;
  loading: boolean;
  
  // Actions
  loadConversations: () => Promise<void>;
  setActiveId: (id: string | null) => void;
  createConversation: (title?: string) => Promise<string>;
  deleteConversation: (id: string) => Promise<void>;
  addMessage: (conversationId: string, message: Message) => Promise<void>;
  updateLatestMessage: (conversationId: string, content: string) => void; // 用于流式输出实时更新
  persistLatestMessage: (conversationId: string, content: string, toolCalls?: ToolCall[]) => Promise<void>;
}

export const useChatStore = create<ChatState>((set, get) => ({
  conversations: [],
  activeId: null,
  loading: false,

  loadConversations: async () => {
    set({ loading: true });
    try {
      const data = await dbService.getAllConversations();
      set({ conversations: data });
      if (data.length > 0 && !get().activeId) {
        set({ activeId: data[0].id });
      }
    } finally {
      set({ loading: false });
    }
  },

  setActiveId: (id) => set({ activeId: id }),

  createConversation: async (title = '新对话') => {
    const newConv: Conversation = {
      id: crypto.randomUUID(), // 现代浏览器原生唯一 ID 生成器
      title,
      messages: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    
    await dbService.saveConversation(newConv);
    set((state) => ({
      conversations: [newConv, ...state.conversations],
      activeId: newConv.id,
    }));
    syncChannel.postMessage({ type: 'DB_UPDATED' });
    return newConv.id;
  },

  deleteConversation: async (id) => {
    await dbService.deleteConversation(id);
    set((state) => {
      const newConvs = state.conversations.filter(c => c.id !== id);
      return {
        conversations: newConvs,
        activeId: state.activeId === id ? (newConvs[0]?.id || null) : state.activeId,
      };
    });
    syncChannel.postMessage({ type: 'DB_UPDATED' });
  },

  addMessage: async (conversationId, message) => {
    await dbService.addMessage(conversationId, message);
    set((state) => ({
      conversations: state.conversations.map(c => 
        c.id === conversationId 
          ? { ...c, messages: [...c.messages, message], updatedAt: Date.now() }
          : c
      )
    }));
    syncChannel.postMessage({ type: 'DB_UPDATED' });
  },

  // 用于在流式响应(Streaming)时，实时更新对话记录中最后一条 AI 消息的内容
  updateLatestMessage: (conversationId, content) => {
    const { conversations } = get();

    set({
      conversations: conversations.map(c => {
        if (c.id === conversationId) {
          const newMessages = [...c.messages];
          const lastMsg = newMessages[newMessages.length - 1];
          if (lastMsg && lastMsg.role === 'assistant') {
            newMessages[newMessages.length - 1] = {
              ...lastMsg,
              content
            };
          }
          return { ...c, messages: newMessages };
        }
        return c;
      })
    });
  },

  persistLatestMessage: async (conversationId, content, toolCalls) => {
    await dbService.updateLatestAssistantMessage(conversationId, content, toolCalls);

    set((state) => ({
      conversations: state.conversations.map((c) => {
        if (c.id !== conversationId) return c;
        const newMessages = [...c.messages];
        const lastMsg = newMessages[newMessages.length - 1];
        if (lastMsg && lastMsg.role === 'assistant') {
          newMessages[newMessages.length - 1] = {
            ...lastMsg,
            content,
            ...(toolCalls ? { tool_calls: toolCalls } : {})
          };
        }
        return { ...c, messages: newMessages, updatedAt: Date.now() };
      })
    }));

    syncChannel.postMessage({ type: 'DB_UPDATED' });
  }
}));
