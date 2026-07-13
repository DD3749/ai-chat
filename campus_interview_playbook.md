# AI Chat 校招前端面试通关手册

> 本文用于 `study/demo-mastery` 的基础训练；完成后再按 `docs/INTERVIEW_MASTERY.md` 学习生产分支，不能用背诵替代代码掌握。

> 目标不是把项目重敲一遍，而是用最小训练成本，把通过率拉到最高。

## 0. 先说结论

1. 你不需要重写整个项目。
2. 你必须手敲 4 段核心代码，证明你不是只会讲故事。
3. 你必须理解 8 个设计决策，能回答追问里的“为什么”和“代价”。
4. 你需要一套固定讲述模板，避免现场表达漂移。

## 1. 面试官在看什么

校招前端看三件事：

1. 基础是否扎实：TypeScript、异步、状态管理、浏览器存储、工程化。
2. 复杂问题是否真的做过：流式通信、异常处理、性能优化、数据一致性。
3. 表达是否工程化：不是“我会”，而是“问题-方案-权衡-结果”。

## 2. 必须手敲代码（P0）

> 这部分建议你在本地空白文件中反复手敲，直到不用看文档也能写出来。

### P0-1. SSE 分片拼接循环（最核心）

参考文件：src/services/llmClient.ts

你要能手敲的结构：

```ts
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

为什么这么写：

1. 网络传输是流，不保证 JSON 边界完整。
2. lines.pop() 把残片保留到下次拼接，避免 parse 报错。
3. onUpdate 传 fullText，UI 层只做展示，不关心底层分片。

面试可说一句话：

“我把不完整网络片段封装在网络层，向上层提供稳定的增量文本流。”

---

### P0-2. 递归式 Tool Calling 闭环

参考文件：src/pages/ChatPage.tsx

你要能手敲的结构：

```ts
const generateReply = async (convId: string, currentContext: Message[]) => {
  await addMessage(convId, aiPlaceholder);

  const chatResult = await llmClient.chat({
    messages: currentContext,
    signal: abortControllerRef.current?.signal,
    onUpdate: (partial) => updateLatestMessage(convId, partial),
  });

  const toolCalls = [...(chatResult.tool_calls || [])];
  await persistLatestMessage(convId, chatResult.content, toolCalls.length ? toolCalls : undefined);

  if (toolCalls.length > 0) {
    const nextContext = [...currentContext, { ...aiPlaceholder, content: chatResult.content, tool_calls: toolCalls }];

    for (const tool of toolCalls) {
      const handler = myToolHandlers[tool.name];
      const args = parseToolArguments(tool.arguments);
      const toolResult = handler ? await handler(args) : '工具调用失败';
      const toolMsg: Message = { id: crypto.randomUUID(), role: 'tool', name: tool.id, content: JSON.stringify(toolResult), createdAt: Date.now() };
      await addMessage(convId, toolMsg);
      nextContext.push(toolMsg);
    }

    await generateReply(convId, nextContext);
  }
};
```

为什么这么写：

1. Tool Calling 本质是多轮对话，不是单次请求。
2. 工具结果必须回填上下文，否则模型无法做第二轮推理。
3. 递归结构让流程自然闭环，代码可读性比多层状态机更好。

面试可说一句话：

“工具调用是模型意图执行链，我把它设计成可递归收敛的多轮流程。”

---

### P0-3. 流式实时更新 + 最终落库一致性

参考文件：src/stores/chatStore.ts、src/services/db.ts

你要能手敲的结构：

```ts
updateLatestMessage: (conversationId, content) => {
  set({
    conversations: get().conversations.map((c) => {
      if (c.id !== conversationId) return c;
      const newMessages = [...c.messages];
      const last = newMessages[newMessages.length - 1];
      if (last && last.role === 'assistant') {
        newMessages[newMessages.length - 1] = { ...last, content };
      }
      return { ...c, messages: newMessages };
    }),
  });
}
```

```ts
persistLatestMessage: async (conversationId, content, toolCalls) => {
  await dbService.updateLatestAssistantMessage(conversationId, content, toolCalls);
  // 再同步内存状态并广播
}
```

为什么这么写：

1. updateLatestMessage 解决“实时显示”。
2. persistLatestMessage 解决“刷新后不丢”。
3. 两段式设计把体验和一致性分离，职责清晰。

面试可说一句话：

“我把流式场景拆成短路径 UI 更新和结束态持久化，兼顾流畅和可靠。”

---

### P0-4. 安全参数解析

参考文件：src/pages/ChatPage.tsx

你要能手敲的结构：

```ts
function parseToolArguments(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {}
  return {};
}
```

为什么这么写：

1. 模型输出不可信，参数可能截断。
2. 不做兜底会在工具执行阶段直接崩溃。
3. 降级为空对象比让整条链路失败更可控。

---

## 3. 必须理解但不要求现场手敲（P1）

### P1-1. Zustand + persist 的选择

参考文件：src/stores/settingStore.ts

要点：

1. 减少全局模板代码，提升开发效率。
2. 订阅粒度细，适合高频更新页面。
3. 配置类数据持久化到 localStorage 即可。

### P1-2. BroadcastChannel 跨标签同步

参考文件：src/App.tsx、src/stores/chatStore.ts

要点：

1. 写入后广播 DB_UPDATED。
2. 其他标签页接收后 reload。
3. 比轮询更轻，实时性更好。

### P1-3. Sliding Window 控制上下文

参考文件：src/pages/ChatPage.tsx

要点：

1. 仅保留最近 N 轮上下文。
2. 控制 token 成本与响应延迟。
3. 避免无上限增长导致失败率上升。

### P1-4. 自动滚动策略

参考文件：src/pages/ChatPage.tsx

要点：

1. 用户接近底部才自动贴底。
2. 用户上翻历史时停止抢焦点。
3. 解决高频流式下滚动抖动。

### P1-5. 懒加载与手动分包

参考文件：src/App.tsx、vite.config.ts

要点：

1. 路由使用 lazy + Suspense。
2. 把 react-vendor 与 markdown-vendor 独立 chunk。
3. 首屏只加载必要业务代码。

### P1-6. TypeScript 类型收敛

参考文件：src/services/llmClient.ts、src/services/toolsRegistry.ts

要点：

1. 去除 any，改用明确结构。
2. 可空链与兜底值防止运行时崩溃。
3. lint、build 通过是质量底线。

## 4. 可以口述，不必手敲（P2）

1. IndexedDB schema 升级策略（version 迁移）。
2. 工具权限隔离与审计（未来可扩展）。
3. 错误监控与埋点（如请求失败分类统计）。

## 5. 你该怎么练（最短 7 天）

### Day 1

1. 手敲 P0-1 两遍。
2. 录音讲解 3 分钟，复盘卡顿点。

### Day 2

1. 手敲 P0-2 两遍。
2. 练习“为什么要递归回填上下文”。

### Day 3

1. 手敲 P0-3 两遍。
2. 重点练“实时更新 vs 最终一致性”。

### Day 4

1. 手敲 P0-4 两遍。
2. 练“模型输出不可信”的异常口径。

### Day 5

1. 串讲 P1 所有模块。
2. 目标：每个点 20 秒讲清。

### Day 6

1. 全流程 mock 面试 2 轮。
2. 每轮限时 25 分钟。

### Day 7

1. 复习错误高频点。
2. 只看摘要，不再扩展新知识。

## 6. 高频追问与标准回答

### Q1: 你怎么保证流式输出不会 JSON 解析失败？

A: 我在网络层维护 buffer，把不完整行留到下一轮拼接，只有完整行才 parse。

### Q2: 你为什么不直接每次都写 DB？

A: 高频写 DB 会增加 IO 压力和复杂度。我的方案是流式阶段优先 UI 更新，结束后统一持久化，体验和一致性都能保证。

### Q3: 为什么选 Zustand 不是 Redux Toolkit？

A: 在这个项目里我更看重更新频率下的订阅粒度和样板代码成本，Zustand 的实现更轻。

### Q4: Tool Calling 为什么要递归？

A: 因为工具执行后需要把结果再喂给模型做下一步推理，本质是多轮链式流程。

### Q5: 你做了哪些性能优化？

A: 上下文窗口、自动滚动保护、路由懒加载、手动 vendor 分包。

## 7. 90 秒自我讲述模板

我做了一个纯前端 AI Chat 项目，重点不在 UI，而在复杂工程问题。
第一，我实现了流式通信，解决了 chunk 截断导致的 JSON 解析问题。
第二，我做了 Tool Calling 闭环，支持工具执行结果回填模型继续推理。
第三，我把消息系统做成实时更新和最终持久化两段式，避免刷新后数据不一致。
第四，我做了工程化收敛，lint/build 全通过，并做了懒加载和手动分包优化首屏。
这个项目让我从“功能实现”升级到“可交付工程”，这也是我最核心的成长。

## 8. 现场红线（不要踩）

1. 不要说“这是唯一解”。要说“这是当前场景下的权衡”。
2. 不要只讲结果，要讲失败场景和兜底。
3. 不要背稿感太重，先说问题再说方案。
4. 不要否认不足，可以说下一步迭代方向。

## 9. 你今天就该完成的动作

1. 手敲 P0-1 和 P0-2 各两遍。
2. 用 3 分钟讲完整项目并录音。
3. 用 10 句话总结“为什么这样设计”。

做到这三件事，你的通过率会比只会背文档的人高很多。
