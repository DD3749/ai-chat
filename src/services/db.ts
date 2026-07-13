import { openDB } from 'idb';
import type { DBSchema, IDBPDatabase } from 'idb';
import type { Conversation, Message, ToolCall } from '../types';

interface ChatDB extends DBSchema {
  conversations: {
    key: string;
    value: Conversation;
    indexes: { 'by-date': number };
  };
}

const DB_NAME = 'ai-chat-db';
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<ChatDB>> | null = null;

export const initDB = () => {
  if (!dbPromise) {
    dbPromise = openDB<ChatDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('conversations')) {
          const store = db.createObjectStore('conversations', { keyPath: 'id' });
          store.createIndex('by-date', 'updatedAt');
        }
      },
    });
  }
  return dbPromise;
};

export const dbService = {
  // 获取所有会话列表（按时间倒序）
  async getAllConversations(): Promise<Conversation[]> {
    const db = await initDB();
    const tx = db.transaction('conversations', 'readonly');
    const store = tx.objectStore('conversations');
    const index = store.index('by-date');
    const all = await index.getAll();
    return all.reverse(); // 最新的在前面
  },

  // 获取单个会话详情
  async getConversation(id: string): Promise<Conversation | undefined> {
    const db = await initDB();
    return db.get('conversations', id);
  },

  // 保存或更新会话
  async saveConversation(conversation: Conversation): Promise<void> {
    const db = await initDB();
    await db.put('conversations', conversation);
  },

  // 删除会话
  async deleteConversation(id: string): Promise<void> {
    const db = await initDB();
    await db.delete('conversations', id);
  },

  // 向特定会话添加消息
  async addMessage(conversationId: string, message: Message): Promise<void> {
    const db = await initDB();
    const tx = db.transaction('conversations', 'readwrite');
    const store = tx.objectStore('conversations');
    const conv = await store.get(conversationId);
    
    if (conv) {
      conv.messages.push(message);
      conv.updatedAt = Date.now();
      await store.put(conv);
    }
    await tx.done;
  },

  // 更新会话中最后一条 assistant 消息（用于流式结束后的持久化）
  async updateLatestAssistantMessage(
    conversationId: string,
    content: string,
    toolCalls?: ToolCall[]
  ): Promise<void> {
    const db = await initDB();
    const tx = db.transaction('conversations', 'readwrite');
    const store = tx.objectStore('conversations');
    const conv = await store.get(conversationId);

    if (conv && conv.messages.length > 0) {
      const latestIndex = conv.messages.length - 1;
      const latest = conv.messages[latestIndex];
      if (latest.role === 'assistant') {
        conv.messages[latestIndex] = {
          ...latest,
          content,
          ...(toolCalls ? { tool_calls: toolCalls } : {})
        };
        conv.updatedAt = Date.now();
        await store.put(conv);
      }
    }

    await tx.done;
  }
};
