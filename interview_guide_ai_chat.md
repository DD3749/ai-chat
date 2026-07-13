# AI Agent 聊天框架架构精解（面试实战版）

> 本文是 Demo 阶段的基础面试材料。生产级追问与学习顺序已统一到 `docs/INTERVIEW_MASTERY.md`。

> 本文复盘 ai-chat 项目的真实演进路径，用 7 个步骤讲清楚：问题是什么、代码怎么解、面试时如何表达设计权衡。

---

## 架构总览
这是一个纯前端 AI Chat 项目，核心目标不是“能聊”，而是“可长期维护、可稳定扩展”。

关键能力包括：

1. 流式响应与分片容错
2. Tool Calling 闭环
3. IndexedDB 持久化
4. 多标签页同步
5. 打包与首屏加载优化

---

## 第 1 步：TypeScript 基建与模块边界

### 问题
类型导入与运行时代码混用时，随着规模增长容易出现构建行为不一致和可读性下降。

### 方案
在 tsconfig 中启用 verbatimModuleSyntax，业务代码中显式使用 type import。

```tsx
import type { Message, ToolCall } from '../types';
import { useSettingStore } from '../stores/settingStore';
```

### 面试表达
“我把类型依赖和运行时依赖做了语法层隔离，减少隐藏副作用，增强可维护性和打包可预测性。”

---

## 第 2 步：状态管理解耦（Zustand + 持久化）

### 问题
跨页面共享模型配置时，Props Drilling 会让维护成本快速上升。

### 方案
采用 Zustand，配置类状态通过 persist 持久化到 localStorage。

```tsx
export const useSettingStore = create<SettingState>()(
  persist(
    (set) => ({
      provider: 'ollama',
      models: { ollama: 'qwen2.5-coder:7b', openai: 'gpt-4o-mini', deepseek: 'deepseek-chat' },
      apiKeys: { openai: '', deepseek: '' },
      setProvider: (provider) => set({ provider }),
    }),
    { name: 'ai-chat-settings', storage: createJSONStorage(() => localStorage) }
  )
);
```

### 面试表达
“我更关注高频更新场景下的订阅粒度和开发复杂度，Zustand 在这个项目上更轻、更快落地。”

---

## 第 3 步：持久化层升级（IndexedDB）

### 问题
聊天记录体量增长后，localStorage 的容量与同步写入特性都会成为瓶颈。

### 方案
使用 idb 封装 IndexedDB，实现异步读写和按会话管理。

```typescript
export const dbService = {
  async addMessage(conversationId: string, message: Message): Promise<void> {
    const db = await initDB();
    const conv = await db.get('conversations', conversationId);
    if (conv) {
      conv.messages.push(message);
      conv.updatedAt = Date.now();
      await db.put('conversations', conv);
    }
  }
}
```

### 面试表达
“把消息放到 IndexedDB 后，数据规模和 UI 线程阻塞问题都更可控，适合长期使用场景。”

---

## 第 4 步：流式网络层（SSE 分片拼接）

### 问题
SSE 返回会被网络切成 chunk，JSON 可能被截断，直接 parse 会报错。

### 方案
维护 buffer，逐行消费完整片段，残片留待下一轮。

```typescript
let fullText = '';
let buffer = '';

while (true) {
  const { done, value } = await reader.read();
  if (done) break;

  buffer += decoder.decode(value, { stream: true });
  const lines = buffer.split('\n');
  buffer = lines.pop() || '';

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed === 'data: [DONE]') continue;
    const data = JSON.parse(trimmed.slice(6));
    const delta = data.choices?.[0]?.delta;
    if (delta?.content) {
      fullText += delta.content;
      onUpdate?.(fullText);
    }
  }
}
```

### 面试表达
“核心是把网络层的不完整性隔离掉，给上层一个稳定的增量文本流。”

---

## 第 5 步：高频渲染与最终一致性

### 问题
流式回调每秒多次更新，若只更新内存、不落库，刷新后可能出现消息不一致。

### 方案
分成两段：

1. updateLatestMessage：仅负责 UI 实时更新
2. persistLatestMessage：流式阶段结束后，把最后一条 assistant 消息持久化到 IndexedDB

```typescript
persistLatestMessage: async (conversationId, content, toolCalls) => {
  await dbService.updateLatestAssistantMessage(conversationId, content, toolCalls);
  set((state) => ({
    conversations: state.conversations.map((c) => {
      if (c.id !== conversationId) return c;
      const newMessages = [...c.messages];
      const lastMsg = newMessages[newMessages.length - 1];
      if (lastMsg && lastMsg.role === 'assistant') {
        newMessages[newMessages.length - 1] = { ...lastMsg, content, ...(toolCalls ? { tool_calls: toolCalls } : {}) };
      }
      return { ...c, messages: newMessages, updatedAt: Date.now() };
    })
  }));
}
```

### 面试表达
“我把实时体验和最终一致性拆开处理，兼顾交互流畅和数据可靠性。”

---

## 第 6 步：Tool Calling 闭环与容错

### 问题
模型返回工具调用时，参数可能是截断或非法 JSON；部分本地模型还会把工具 JSON 当普通文本吐出。

### 方案

1. 标准 tool_calls 直接执行
2. 当 tool_calls 为空但文本疑似工具 JSON 时，正则兜底提取
3. 参数解析失败时降级为空对象，避免执行阶段崩溃

```typescript
function parseToolArguments(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {}
  return {};
}

for (const tool of toolCalls) {
  const handler = myToolHandlers[tool.name];
  const args = parseToolArguments(tool.arguments);
  const toolResult = handler ? await handler(args) : '工具调用失败：未找到对应处理函数';
  nextContext.push({ role: 'tool', name: tool.id, content: JSON.stringify(toolResult) });
}
```

### 面试表达
“Tool Calling 不只是调用成功，还要考虑异常格式、回填上下文和多轮递归收敛。”

---

## 第 7 步：性能与工程化收敛

### 1. 多标签页同步
使用 BroadcastChannel，在会话变更后广播 DB_UPDATED 事件，其他标签页主动刷新会话列表。

### 2. 上下文窗口控制
发送给模型前采用 Sliding Window，只保留最近 10 轮上下文，限制 token 增长。

### 3. 滚动性能保护
只有用户接近底部时才自动贴底，避免高频流式更新下滚动抖动。

### 4. 首屏与打包优化

1. 路由懒加载：ChatPage 与 SettingsPage 改为 lazy + Suspense
2. 手动分包：将 react-vendor 与 markdown-vendor 拆分为独立 chunk

```tsx
const ChatPage = lazy(() => import('./pages/ChatPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
```

```ts
manualChunks(id) {
  if (id.includes('react-markdown') || id.includes('rehype-highlight') || id.includes('highlight.js')) {
    return 'markdown-vendor';
  }
  if (id.includes('node_modules/react/') || id.includes('react-dom') || id.includes('react-router-dom')) {
    return 'react-vendor';
  }
}
```

### 5. 质量门槛
当前工程以 lint 全通过、build 全通过作为提交前门槛。

---

## 面试总结模板（30 秒）
这个项目的核心不是单点功能，而是端到端工程能力：

1. 我实现了流式通信、工具调用和离线持久化
2. 我解决了流式阶段的渲染性能与最终一致性
3. 我做了可验证的工程收敛（lint/build/分包）

如果继续迭代，下一步会补充：消息检索索引、工具权限控制、失败重试与观测埋点。
