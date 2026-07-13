# AI Chat Agent 完全掌握指南

> 本文对应冻结的 `study/demo-mastery` 纯前端版本，用于先打基础。生产分支新增内容请按 `docs/INTERVIEW_MASTERY.md` 继续学习。

这份文档的目标不是让你“背项目”，而是让你真正掌握它：你要能讲清楚它为什么这样设计，能手写核心逻辑，能定位问题，能回答面试追问，也能继续扩展它。

建议你按顺序学习。每一章都有一个明确目标，学完后用文末的自测题检查自己。

## 1. 项目一句话定位

这是一个纯前端 AI Chat Agent 项目，核心能力包括：

- 多模型接入：Ollama、OpenAI、DeepSeek。
- 流式响应：支持 SSE / JSONL 流式输出。
- Tool Calling：模型可以请求前端执行本地工具，再把工具结果回填给模型。
- 本地持久化：会话记录存 IndexedDB，设置项存 localStorage。
- 多标签同步：使用 BroadcastChannel 同步会话变更。
- 工程化收口：TypeScript、ESLint、生产构建、核心逻辑测试。

面试时可以这样开场：

> 我做的不是一个简单聊天 UI，而是一个前端侧 AI Agent 原型。重点在流式通信、工具调用闭环、本地持久化、一致性和安全边界。我把网络分片解析、工具参数校验这些容易出问题的逻辑抽成了可测试模块，并补了核心测试。

## 2. 你需要先掌握的前置知识

### React

你至少要理解：

- 函数组件。
- `useState` 管理局部状态。
- `useEffect` 处理副作用。
- `useRef` 保存跨渲染的可变对象。
- 组件重新渲染的触发条件。

本项目对应文件：

- `src/pages/ChatPage.tsx`
- `src/components/ChatMessage.tsx`
- `src/components/Sidebar.tsx`

### TypeScript

你至少要理解：

- interface / type。
- 联合类型。
- 可选字段。
- `import type`。
- `unknown` 比 `any` 更安全。

本项目对应文件：

- `src/types/index.ts`
- `src/services/llmClient.ts`
- `src/services/toolValidation.ts`

### 浏览器能力

你需要理解：

- `fetch`
- `ReadableStream`
- `AbortController`
- `IndexedDB`
- `localStorage`
- `BroadcastChannel`

这些是这个项目比普通 CRUD 更有价值的地方。

## 3. 项目目录结构

```text
src/
  App.tsx                    路由和整体布局
  main.tsx                   React 入口
  components/
    Sidebar.tsx              会话侧边栏
    ChatMessage.tsx          消息渲染，含 Markdown 和代码高亮
  pages/
    ChatPage.tsx             聊天主流程，项目最核心文件之一
    SettingsPage.tsx         模型和 API 配置页
  services/
    llmClient.ts             大模型请求层
    streamParser.ts          流式分片解析，可测试核心模块
    toolValidation.ts        工具参数解析、校验、恢复
    toolsRegistry.ts         工具定义和本地工具处理函数
    db.ts                    IndexedDB 封装
  stores/
    chatStore.ts             会话状态和消息持久化
    settingStore.ts          模型配置状态
  types/
    index.ts                 项目共享类型
tests/
  core.test.ts               核心逻辑测试
```

你要优先掌握这 5 个文件：

1. `src/pages/ChatPage.tsx`
2. `src/services/llmClient.ts`
3. `src/services/streamParser.ts`
4. `src/services/toolValidation.ts`
5. `src/stores/chatStore.ts`

## 4. 整体架构图

```mermaid
flowchart TD
  U["用户输入"] --> CP["ChatPage"]
  CP --> CS["chatStore"]
  CS --> DB["IndexedDB"]
  CP --> LLM["llmClient"]
  LLM --> SP["streamParser"]
  LLM --> API["Ollama / OpenAI / DeepSeek"]
  API --> LLM
  LLM --> CP
  CP --> TV["toolValidation"]
  CP --> TR["toolsRegistry"]
  TR --> CP
  CP --> CS
  CS --> BC["BroadcastChannel"]
  BC --> CS
```

这张图你要能口述：

1. 用户在 `ChatPage` 输入消息。
2. 消息先进入 `chatStore`，再通过 `dbService` 存入 IndexedDB。
3. `ChatPage` 调用 `llmClient.chat` 请求模型。
4. `llmClient` 读取流式响应，并用 `streamParser` 处理分片。
5. 如果模型返回 tool call，`ChatPage` 使用 `toolValidation` 校验参数。
6. 校验通过后执行 `toolsRegistry` 里的本地工具。
7. 工具结果作为 `role: tool` 消息回填上下文，再次请求模型。
8. 会话更新通过 BroadcastChannel 同步到其他标签页。

## 5. 从启动到页面渲染

入口是 `src/main.tsx`：

```tsx
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
```

它只做一件事：把 React 应用挂载到 `#root`。

`src/App.tsx` 做三件事：

1. 创建路由。
2. 加载会话列表。
3. 监听多标签同步事件。

关键设计：

```tsx
const ChatPage = lazy(() => import('./pages/ChatPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
```

这叫路由懒加载。好处是首屏不需要一次性加载所有页面代码。

面试表达：

> 我把 ChatPage 和 SettingsPage 做成路由级懒加载，减少首屏 JS 体积。对于聊天应用来说，设置页不是首屏必要资源，所以延迟加载更合理。

## 6. 状态管理：Zustand 为什么适合这个项目

本项目有两类状态：

### 设置状态

文件：`src/stores/settingStore.ts`

包括：

- 当前 provider。
- 每个 provider 的 model。
- API Key。
- Base URL。

这些数据变化不频繁，体积也小，所以用 Zustand persist 存到 localStorage。

你要注意一个安全点：

> API Key 存 localStorage 只适合本地 Demo，不适合生产。生产环境应该使用服务端代理、短期 token 或更严格的密钥管理。

### 聊天状态

文件：`src/stores/chatStore.ts`

包括：

- `conversations`
- `activeId`
- `loading`
- 新增会话
- 删除会话
- 新增消息
- 流式更新最新 assistant 消息
- 流结束后持久化最新 assistant 消息

最重要的是这两个函数：

```ts
updateLatestMessage(conversationId, content)
persistLatestMessage(conversationId, content, toolCalls)
```

它们体现了一个关键设计：

- 流式阶段：只更新内存里的 UI，保证显示顺滑。
- 流结束后：再写入 IndexedDB，保证刷新后不丢数据。

面试表达：

> 我把流式响应拆成实时 UI 更新和最终持久化两段。这样不会每个 token 都写 DB，减少 IO 压力，也能保证最终数据一致。

## 7. IndexedDB 持久化

文件：`src/services/db.ts`

为什么不用 localStorage 存聊天记录？

- localStorage 是同步 API，会阻塞主线程。
- localStorage 容量有限。
- 聊天记录会持续增长。
- 消息数组结构更适合 IndexedDB。

本项目使用 `idb` 简化 IndexedDB 操作。

核心 schema：

```ts
interface ChatDB extends DBSchema {
  conversations: {
    key: string;
    value: Conversation;
    indexes: { 'by-date': number };
  };
}
```

这里的重点是 `by-date` 索引。它让会话可以按更新时间排序。

面试表达：

> 会话列表天然需要按更新时间排序，所以我在 IndexedDB object store 里建立了 `updatedAt` 索引，读取后反转，让最新会话排在最前面。

## 8. 一条消息从发送到展示的完整链路

文件：`src/pages/ChatPage.tsx`

用户点击发送后，`handleSend` 做这些事：

1. 检查输入是否为空。
2. 如果当前没有会话，自动创建新会话。
3. 构造 user message。
4. 把 user message 加入 store 和 IndexedDB。
5. 清空输入框。
6. 设置 `isGenerating = true`。
7. 创建 `AbortController`。
8. 调用 `generateReply`。

简化流程：

```text
handleSend
  -> addMessage(user)
  -> generateReply
    -> addMessage(empty assistant placeholder)
    -> llmClient.chat
    -> updateLatestMessage(streaming content)
    -> persistLatestMessage(final content)
```

为什么先创建空 assistant 消息？

因为流式输出过程中，UI 需要一个可更新的位置。每次模型返回新文本时，只更新最后一条 assistant 消息。

面试表达：

> 我先创建 assistant 占位消息，再随着流式响应更新这条消息的 content。这样 UI 始终只追加一次 assistant 节点，后续是内容更新，而不是不断插入新消息。

## 9. 流式响应为什么难

很多人会以为模型返回的是一整段 JSON，其实流式响应不是这样。

网络层返回的是 chunk。chunk 不保证 JSON 边界完整。

例如你可能收到：

```text
data: {"choices":[{"delta":{"content":"你
```

下一次才收到：

```text
好"}}]}
```

如果你每次收到 chunk 就直接 `JSON.parse`，一定会偶发失败。

所以本项目抽出了：

文件：`src/services/streamParser.ts`

核心函数：

```ts
splitStreamChunk(previous, chunk)
```

它做的事：

1. 把上一次残留片段和本次 chunk 拼起来。
2. 按 `\n` 切成多行。
3. 最后一行可能不完整，放回 remainder。
4. 只把完整行交给 JSON parser。

面试表达：

> 流式网络传输只保证字节顺序，不保证业务 JSON 边界。我用 buffer 保存不完整行，只解析完整消息，把网络不确定性隔离在解析层。

## 10. OpenAI SSE 解析

OpenAI / DeepSeek 使用类似 SSE 的格式：

```text
data: {"choices":[{"delta":{"content":"hello"}}]}
data: [DONE]
```

本项目用：

```ts
parseOpenAIStreamLine(line)
```

解析出：

- 是否结束。
- 普通文本增量。
- 工具调用增量。

工具调用更麻烦，因为工具参数也可能被拆成多段：

```text
{"city":
"北京"}
```

所以项目用：

```ts
appendOpenAIToolCallDeltas(buffer, deltas)
collectOpenAIToolCalls(buffer)
```

把同一个 index 的 tool call 增量拼回完整参数。

面试表达：

> OpenAI 的 tool call 在流式模式下不是一次返回完整 JSON，而是按 delta 多次返回。我用 index 作为聚合键，把 name、id 和 arguments 分片逐步拼回完整调用。

## 11. Ollama JSONL 解析

Ollama 返回的是一行一个 JSON，类似：

```json
{"message":{"content":"你好"}}
```

或者：

```json
{"message":{"tool_calls":[{"function":{"name":"get_weather","arguments":{"city":"北京"}}}]}}
```

本项目用：

```ts
parseOllamaStreamLine(line)
```

把 Ollama 的结构统一转成项目内部的 `ToolCall` 格式。

为什么要统一格式？

因为上层 `ChatPage` 不应该关心不同模型供应商的返回差异。网络适配层要把差异消化掉，给业务层稳定结构。

面试表达：

> 我把 provider 差异收敛在 llmClient 和 streamParser 里，上层只处理统一的 ChatResult，降低业务层复杂度。

## 12. Tool Calling 闭环

文件：

- `src/pages/ChatPage.tsx`
- `src/services/toolsRegistry.ts`
- `src/services/toolValidation.ts`

Tool Calling 的本质不是“调用一次函数”，而是多轮对话：

```mermaid
sequenceDiagram
  participant User
  participant UI as ChatPage
  participant LLM as Model
  participant Tool as Local Tool

  User->>UI: 提问
  UI->>LLM: 发送上下文
  LLM-->>UI: 返回 tool_calls
  UI->>UI: 校验工具名和参数
  UI->>Tool: 执行工具
  Tool-->>UI: 返回工具结果
  UI->>LLM: 回填 role=tool 的消息
  LLM-->>UI: 返回最终回答
```

这就是项目里的 `generateReply` 递归逻辑。

为什么用递归？

因为工具调用可能发生多轮。模型拿到一个工具结果后，可能继续请求另一个工具。递归表达这个流程很自然。

但递归必须有边界。本项目加了：

```ts
MAX_TOOL_CALL_ROUNDS = 3
```

防止模型一直请求工具导致无限调用。

面试表达：

> Tool Calling 是模型意图执行链，不是一次请求。我用递归表达多轮闭环，同时加最大轮数防止失控。

## 13. 工具注册与参数校验

文件：`src/services/toolsRegistry.ts`

工具定义包括：

- name
- description
- parameters
- required

示例：

```ts
{
  type: "function",
  function: {
    name: "get_weather",
    parameters: {
      type: "object",
      properties: {
        city: { type: "string" }
      },
      required: ["city"]
    }
  }
}
```

文件：`src/services/toolValidation.ts`

它做三件事：

1. `parseToolArguments`：把字符串参数解析成对象。
2. `validateToolArguments`：检查工具是否注册、必填字段是否存在、字段类型是否正确。
3. `recoverToolCallsFromText`：处理本地模型把工具 JSON 当普通文本吐出来的情况。

为什么需要校验？

因为模型输出不可信。它可能：

- 调不存在的工具。
- 少传参数。
- 参数类型错误。
- 输出半截 JSON。
- 把 tool call 当普通文本输出。

面试表达：

> 大模型输出不能当成可信输入，所以工具调用前必须过白名单和参数 schema。否则前端执行本地能力时风险很高。

## 14. 请求中断 AbortController

文件：`src/pages/ChatPage.tsx`

用户点击停止生成时：

```ts
abortControllerRef.current.abort()
```

`llmClient.chat` 把 signal 传给 fetch：

```ts
fetch(url, { signal })
```

这样浏览器会中断网络请求。

为什么 `AbortController` 放在 ref 里？

因为它不需要触发渲染，但需要在多次函数调用之间保持同一个引用。

面试表达：

> AbortController 属于命令式副作用对象，不适合放 state，因为它变化不需要渲染 UI。我用 useRef 保存它，停止按钮可以随时拿到当前请求控制器。

## 15. 自动滚动策略

文件：`src/pages/ChatPage.tsx`

项目维护了：

```ts
autoScrollAllowed
```

如果用户接近底部，流式输出时自动滚到底。

如果用户向上翻历史消息，就停止自动滚动。

为什么要这样？

因为流式输出会频繁更新，如果强制滚到底，会打断用户阅读历史内容。

面试表达：

> 我没有简单地每次消息更新都 scrollIntoView，而是判断用户是否接近底部。只有接近底部才自动贴底，避免流式输出抢用户阅读焦点。

## 16. Markdown 渲染和代码高亮

文件：`src/components/ChatMessage.tsx`

assistant 消息使用：

```tsx
<ReactMarkdown rehypePlugins={[rehypeHighlight]}>
  {message.content}
</ReactMarkdown>
```

这样模型返回的 Markdown 可以正常渲染，代码块也能高亮。

安全点：

项目没有使用 `dangerouslySetInnerHTML`，这比直接插入 HTML 安全。

面试表达：

> AI 输出是用户不可控内容，我没有用 dangerouslySetInnerHTML，而是通过 ReactMarkdown 渲染 Markdown，降低 XSS 风险。

## 17. 多标签同步

文件：

- `src/App.tsx`
- `src/stores/chatStore.ts`

每次 DB 更新后：

```ts
syncChannel.postMessage({ type: 'DB_UPDATED' })
```

其他标签页收到后：

```ts
loadConversations()
```

为什么不用轮询？

BroadcastChannel 更轻量，只有变更时才通知。

面试表达：

> 多标签同步我用了 BroadcastChannel。相比轮询，它更实时，也不会产生持续无意义请求。

## 18. 构建优化

文件：`vite.config.ts`

手动分包：

```ts
manualChunks(id) {
  if (id.includes('react-markdown') || id.includes('rehype-highlight')) {
    return 'markdown-vendor';
  }
  if (id.includes('react') || id.includes('react-dom')) {
    return 'react-vendor';
  }
}
```

为什么要拆 Markdown？

Markdown 渲染和代码高亮依赖较重，拆成单独 chunk 后可以让主业务包更清晰，也方便缓存。

面试表达：

> 我把 React 生态和 Markdown 高亮依赖拆成独立 vendor chunk，让缓存粒度更明确，避免业务代码更新时所有三方依赖都重新下载。

## 19. 测试怎么证明项目不是只会跑

文件：`tests/core.test.ts`

目前测试覆盖：

- 分片残留保留。
- OpenAI SSE 文本解析。
- OpenAI tool call 分片组装。
- Ollama tool call 标准化。
- 工具参数解析。
- 工具 schema 校验。
- 工具 JSON 泄漏恢复。

运行：

```bash
npm run test
```

为什么测试这些？

因为这些是最容易出线上 bug 的纯逻辑部分，而且不依赖浏览器 UI，适合做快速单元测试。

面试表达：

> 我优先测试纯逻辑边界，比如流式分片和工具参数校验。UI e2e 可以后续补，但这些核心逻辑必须先可验证。

## 20. 常用命令

```bash
npm run dev
```

启动开发环境。

```bash
npm run test
```

运行核心测试。

```bash
npm run lint
```

检查代码规范。

```bash
npm run build
```

类型检查并生产打包。

```bash
npm run preview
```

预览生产构建结果。

## 21. 你必须能手写的 4 段核心逻辑

### 1. 流式分片 buffer

```ts
function splitStreamChunk(previous: string, chunk: string) {
  const parts = (previous + chunk).split('\n');
  const remainder = parts.pop() ?? '';
  return { lines: parts, remainder };
}
```

你要能解释：

- 为什么要拼 previous。
- 为什么最后一段要 pop 出来。
- 为什么只解析完整行。

### 2. OpenAI tool call 增量组装

```ts
if (!buffer[delta.index]) {
  buffer[delta.index] = { id: delta.id, name: '', arguments: '' };
}
buffer[delta.index].arguments += delta.function?.arguments ?? '';
```

你要能解释：

- 为什么用 index 作为聚合键。
- 为什么 arguments 是累加字符串。
- 为什么最后统一 collect。

### 3. 工具参数安全解析

```ts
try {
  const parsed = JSON.parse(raw) as unknown;
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    return parsed as Record<string, unknown>;
  }
} catch {
  return {};
}
```

你要能解释：

- 为什么不用 `any`。
- 为什么数组不算合法参数对象。
- 为什么失败时返回空对象而不是直接抛错。

### 4. Tool Calling 闭环

```text
模型返回 tool_calls
  -> 校验工具名和参数
  -> 执行本地工具
  -> role=tool 回填上下文
  -> 再次请求模型
```

你要能解释：

- 为什么工具结果必须回填给模型。
- 为什么要限制最大轮数。
- 为什么工具调用不能完全信任模型输出。

## 22. 面试官高频追问

### Q1：为什么不用 localStorage 存聊天记录？

答：

localStorage 是同步 API，会阻塞主线程，而且容量有限。聊天记录会持续增长，结构也更复杂，所以更适合 IndexedDB。配置项体积小、变化少，才适合 localStorage。

### Q2：流式响应为什么需要 buffer？

答：

网络 chunk 不保证 JSON 边界完整。一个 JSON 可能被拆成两次返回。如果直接 parse 当前 chunk，会出现偶发解析失败。buffer 可以保留不完整片段，下一次继续拼接。

### Q3：为什么 Tool Calling 要递归？

答：

工具调用是多轮过程。模型先提出工具调用意图，前端执行工具后，还要把结果回填给模型，让模型继续推理生成最终回答。这个链路天然可能多轮，所以递归表达更直观。

### Q4：递归会不会无限循环？

答：

会有风险，所以项目设置了 `MAX_TOOL_CALL_ROUNDS`。达到最大轮数后停止继续调用，并把提示写入 assistant 消息，避免模型持续请求工具导致失控。

### Q5：模型输出工具参数不合法怎么办？

答：

先用 `parseToolArguments` 解析，失败就降级为空对象；然后用 `validateToolArguments` 做工具白名单、必填字段和类型校验。校验失败时返回结构化错误，而不是继续执行工具。

### Q6：为什么不每次 token 更新都写 IndexedDB？

答：

流式 token 更新频率很高，每次都写 DB 会增加 IO 压力，也会让一致性逻辑更复杂。项目选择流式阶段更新内存态，结束后一次性持久化。

### Q7：API Key 存 localStorage 安全吗？

答：

不适合生产。这个项目定位是本地学习和 Demo。生产环境应该通过服务端代理调用模型，或者使用短期凭证，避免长期密钥暴露在浏览器端。

### Q8：为什么要把 streamParser 抽出来？

答：

流式分片解析是纯逻辑，独立出来后更容易测试，也让 `llmClient` 更专注请求流程。这样面试和维护时都更清晰。

## 23. 调试问题时怎么定位

### 页面打不开

检查：

1. `npm install` 是否成功。
2. `npm run dev` 是否启动。
3. 浏览器控制台是否有报错。

### Ollama 不能用

检查：

1. 本地 Ollama 是否启动在 `127.0.0.1:11434`。
2. `vite.config.ts` 代理是否正确。
3. 设置页 model 是否存在。

### OpenAI / DeepSeek 不能用

检查：

1. API Key 是否填写。
2. Base URL 是否正确。
3. 浏览器 Network 里响应状态码是什么。
4. 是否遇到浏览器跨域限制。

### 流式输出中断

检查：

1. Network 请求是否被取消。
2. 是否点击了停止生成。
3. `llmClient.ts` catch 分支是否捕获错误。
4. 供应商是否返回非标准流格式。

### 工具不执行

检查：

1. 模型是否真的返回了 `tool_calls`。
2. 工具名是否存在于 `toolsRegistry.ts`。
3. 参数是否通过 `validateToolArguments`。
4. 是否达到 `MAX_TOOL_CALL_ROUNDS`。

## 24. 当前项目的真实不足

你面试时不要假装项目完美。能主动讲限制，反而更像真实开发者。

当前不足：

1. API Key 在 localStorage，不适合生产。
2. 工具系统只有 mock，没有真实权限弹窗和审计。
3. 没有 Playwright e2e 测试。
4. 没有错误埋点和性能监控。
5. 长会话只做了简单 sliding window，没有摘要压缩。
6. 流式 UI 更新还可以进一步节流，降低长文本渲染压力。

可以这样说：

> 当前项目是前端侧 Agent 原型，我已经补了核心逻辑的单元测试和工具安全边界。如果继续生产化，我会优先做服务端代理、工具权限系统、e2e 测试、错误监控和长上下文摘要。

## 25. 进阶扩展路线

### 第一阶段：补 e2e

使用 Playwright 覆盖：

- 新建会话。
- 发送消息。
- 停止生成。
- 删除会话。
- 设置页切换 provider。

### 第二阶段：工具权限系统

工具执行前展示确认弹窗：

- 工具名。
- 参数。
- 可能影响。
- 允许 / 拒绝。

### 第三阶段：服务端代理

把 OpenAI / DeepSeek 请求放到服务端：

- 浏览器不保存 API Key。
- 服务端做鉴权。
- 服务端做限流。
- 服务端做日志审计。

### 第四阶段：长上下文优化

当前是简单保留最近 N 条。后续可以做：

- 对旧消息做摘要。
- 重要消息固定保留。
- 工具结果单独压缩。

### 第五阶段：监控与可观测性

记录：

- 首 token 时间。
- 总响应时间。
- 中断次数。
- 工具调用成功率。
- API 错误率。

## 26. 7 天掌握计划

### Day 1：跑通项目

目标：

- 能启动项目。
- 能切换设置页。
- 能创建和删除会话。

任务：

```bash
npm run dev
npm run test
npm run lint
npm run build
```

### Day 2：掌握状态和持久化

重点文件：

- `settingStore.ts`
- `chatStore.ts`
- `db.ts`

你要能解释：

- 设置为什么存 localStorage。
- 聊天为什么存 IndexedDB。
- `updateLatestMessage` 和 `persistLatestMessage` 的区别。

### Day 3：掌握流式响应

重点文件：

- `llmClient.ts`
- `streamParser.ts`
- `tests/core.test.ts`

你要能手写：

- `splitStreamChunk`
- OpenAI SSE 行解析
- tool call 增量组装

### Day 4：掌握 Tool Calling

重点文件：

- `ChatPage.tsx`
- `toolsRegistry.ts`
- `toolValidation.ts`

你要能画出：

```text
LLM -> tool_calls -> validate -> execute -> role=tool -> LLM
```

### Day 5：掌握异常边界

重点：

- AbortController。
- 参数解析失败。
- 未注册工具。
- 最大工具轮数。
- response body 为空。

### Day 6：准备面试表达

练习 90 秒项目介绍：

> 我做了一个纯前端 AI Chat Agent，核心不是 UI，而是大模型应用里的工程链路。我实现了 OpenAI / DeepSeek SSE 和 Ollama JSONL 的流式解析，并用 buffer 处理网络分片不完整问题；我做了 Tool Calling 闭环，支持工具结果回填模型继续推理，同时加了工具白名单、参数校验和最大轮数；聊天记录用 IndexedDB 持久化，配置用 localStorage，流式阶段更新内存态，结束后统一落库；最后我把核心解析和工具校验抽成纯函数，并用 Node 原生测试覆盖关键边界。

### Day 7：模拟追问

让别人连续追问：

- 为什么这么设计？
- 不这么做会怎样？
- 这个方案有什么缺点？
- 如果生产化你会怎么改？

你能回答这四类问题，就说明你不是背项目。

## 27. 最终掌握标准

如果你能做到下面 10 件事，就算真正掌握了：

1. 不看文档说清楚项目整体架构。
2. 能画出消息发送完整链路。
3. 能解释为什么流式响应需要 buffer。
4. 能手写 `splitStreamChunk`。
5. 能解释 OpenAI tool call 为什么要按 index 聚合。
6. 能解释 Tool Calling 为什么是多轮闭环。
7. 能说清楚 IndexedDB 和 localStorage 的取舍。
8. 能定位一次工具不执行的问题。
9. 能说出项目的 5 个不足。
10. 能提出下一步生产化方案。

记住：面试官真正想看的是你有没有工程判断力。这个项目的价值不在“用了 AI”，而在你把 AI 应用里不稳定、不可信、高频更新、需要持久化的部分做了边界设计。
