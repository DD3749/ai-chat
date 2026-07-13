# AI Chat Agent + Sky Monitor SDK

一个基于 React、TypeScript、Vite 的 AI Agent 工作台与前端监控 SDK 联动项目。项目重点不是普通聊天 UI，而是围绕大模型应用里的工程问题做设计：流式响应解析、Tool Calling 闭环、Responses API 适配、本地知识库检索、Agent Trace、Sky Monitor SDK 联动、MCP 工具适配、本地持久化、多标签同步、工具权限确认和核心逻辑测试。

当前学习入口：[AI Chat Demo 完全掌握路线](./docs/demo_mastery_path.md)。先完成 Demo 毕业门槛，再进入生产级升级。

## 技术栈

- React 19 + React Router
- TypeScript
- Zustand
- IndexedDB + idb
- React Markdown + rehype-highlight
- Vite
- Node 原生 test runner

## 核心能力

### 多模型与多协议适配

`src/services/llmClient.ts` 支持 Ollama、OpenAI、DeepSeek 三类 provider：

- Ollama：JSONL 流式响应。
- OpenAI / DeepSeek：Chat Completions SSE 流式响应。
- OpenAI：可在设置页切换 Chat Completions / Responses API。

协议差异被收敛在 `llmClient` 和 `streamParser`，上层页面只处理统一的 `ChatResult`。

### 流式响应解析

`src/services/streamParser.ts` 维护 buffer 缓冲区，将上一次残留片段和本次 chunk 拼接，只解析完整行，避免网络 chunk 截断导致 JSON 解析失败。

当前覆盖：

- OpenAI Chat Completions 文本增量。
- OpenAI Chat Completions tool call delta 聚合。
- OpenAI Responses API `response.output_text.delta` 事件。
- OpenAI Responses API function call 事件。
- Ollama JSONL 文本和工具调用。

### Responses API 适配

OpenAI provider 支持在设置页切换到 Responses API。项目会将历史消息转换为 Responses API input item：

- 普通 user / assistant / system 消息。
- `function_call` 工具调用项。
- `function_call_output` 工具结果项。

这让项目不只停留在旧版 Chat Completions，也能展示面向新 API 的适配能力。

### Tool Calling 闭环

`src/pages/ChatPage.tsx` 将 Tool Calling 设计成多轮闭环：

1. 模型返回工具调用意图。
2. 前端解析并校验工具名和参数。
3. 用户在权限弹窗中确认是否允许执行。
4. 前端执行本地工具。
5. 工具结果以 `role: tool` 回填上下文。
6. 再次请求模型生成最终回答。

为了避免失控递归，项目在 `src/services/toolValidation.ts` 中加入最大工具轮数、工具注册表校验、参数 JSON 解析和参数类型校验。

### 工具权限确认

模型请求工具时不会直接执行。页面会展示工具名和参数，用户选择“允许执行”后才调用本地工具；如果拒绝，会把结构化错误作为 tool result 回填给模型。

这个设计可以在面试中强调：**大模型输出不是可信输入，前端侧工具能力必须有权限边界。**

### 文件上传与本地知识库检索

`src/stores/knowledgeStore.ts` 和 `src/services/knowledgeDb.ts` 实现了一个浏览器本地知识库：

- 上传 `.txt`、`.md`、`.json`、`.csv`、源码等文本文件。
- 对文件做大小和类型限制，避免把非文本或超大文件塞进前端内存。
- 使用 IndexedDB 保存文件元信息和 chunk。
- 发送消息前用关键词检索命中的 chunk。
- 将命中片段构造成 system context 注入模型，但不把整库上传给模型。

这块可以按 RAG 最小闭环来讲：**上传 -> 切片 -> 本地索引 -> 检索 -> 引用注入 -> 生成**。

### Agent Trace

聊天页右侧有 Agent Trace 面板，会记录：

- 用户问题进入。
- 知识库检索命中情况。
- 模型流式生成轮次。
- 工具权限等待、允许、拒绝。
- 工具执行与最终完成状态。

它不是简单日志，而是把 Agent 的状态机显性化，便于调试流式生成、工具调用和 RAG 上下文注入。

### Sky Monitor SDK 联动

项目内置了一个可拆分为独立 npm 包的 `sky-monitor-sdk` 原型：

- 插件化核心：Session、Error、Performance、Route、Replay 采样插件。
- AI 流式指标：TTFT、TTLB、chunk 数量、Stall 次数、abort/error 状态。
- 弱网上报链路：`sendBeacon`、`fetch keepalive`、IndexedDB 离线队列。
- AI Chat 联动：右侧 Monitor 面板展示风险等级和最近事件。
- Tool Calling 联动：模型可通过 `get_monitor_snapshot` 工具读取监控快照，辅助分析卡顿、失败和错误。

这让项目从“会聊天”升级为“能观测和诊断 AI 应用运行状态”的工作台。

### 本地持久化

聊天记录使用 IndexedDB 保存，配置类信息使用 Zustand persist 存入 localStorage。聊天消息的流式阶段只更新内存态，流结束后统一落库，兼顾实时体验和最终一致性。

### 多标签同步

项目使用 `BroadcastChannel` 广播会话变更事件。一个标签页新增、删除或更新会话后，其他标签页会主动刷新会话列表。

### 交互与工程优化

- `AbortController` 支持停止生成。
- 智能滚动避免流式输出打断用户阅读历史消息。
- 流式输出使用 `requestAnimationFrame` 合并 UI 更新，降低高频 chunk 导致的重复 render。
- 长会话只渲染最近消息窗口，减少 DOM 节点压力。
- Markdown 默认不启用 raw HTML，并通过 `allowedElements` 收窄可渲染标签范围。
- `ReactMarkdown + rehype-highlight` 渲染 Markdown 和代码块。
- 路由级 `lazy + Suspense` 懒加载。
- Vite `manualChunks` 拆分 React vendor 和 Markdown vendor。

### MCP 工具适配

`src/services/mcpAdapter.ts` 提供 MCP tool schema 到项目内部 Function Calling 工具定义的转换：

- MCP `inputSchema` 转成 Chat Completions 风格 `tools`。
- `integer` 归一成前端工具校验可识别的 `number`。
- 提供 `tools/call` JSON-RPC 请求构造方法。

这让项目从“写死本地 mock 工具”升级到“可以接外部工具协议”的架构。

## 目录结构

```text
src/
  components/       UI 组件
  pages/            路由页面
  services/         LLM 请求、流解析、工具注册、知识库、MCP、DB 服务
  monitor-sdk/      插件化监控 SDK、SSE 指标、离线队列、Replay 采样
  stores/           Zustand 状态
  types/            共享类型
packages/
  sky-monitor-sdk/  SDK 独立包边界与构建契约
docs/
  production_proxy_design.md  生产代理与安全设计
  monitor_sdk_p0_p1_p2.md     监控 SDK 联动说明
  resume_monitor_sdk_linkage.md 监控 SDK 简历写法
tests/
  core.test.ts      流式解析与工具校验核心测试
```

## 运行命令

```bash
npm install
npm run dev
npm run test
npm run lint
npm run build
```

Ollama 默认通过 Vite 代理访问 `http://127.0.0.1:11434`。OpenAI / DeepSeek 需要在设置页填写 API Key 和 Base URL。

## 质量门禁

当前项目补充了核心纯函数测试，覆盖：

- 流式 chunk 残片保留。
- OpenAI Chat Completions SSE 文本和工具调用增量组装。
- OpenAI Responses API 文本事件和 function call 事件解析。
- Ollama tool call 标准化。
- 工具参数解析和 schema 校验。
- 本地模型把工具 JSON 当普通文本吐出时的恢复逻辑。
- 知识库切片、检索和 context 构造。
- MCP tool schema 适配与 `tools/call` 请求构造。
- AI 流式监控指标 TTFT / TTLB / Stall 计算。
- 监控快照分析和风险等级摘要。

## 面试可讲点

这个项目可以按“问题 - 方案 - 取舍 - 结果”来讲：

- 为什么流式响应不能直接 `JSON.parse`。
- 为什么 Responses API 和 Chat Completions 要做适配层隔离。
- 为什么 Tool Calling 本质是多轮上下文闭环。
- 为什么工具调用前需要用户确认、白名单校验和参数校验。
- 为什么 RAG 不能把整库无脑塞进 prompt，而要先检索再注入引用片段。
- 为什么 Agent Trace 对排查“检索到了但模型没用”“工具卡住”“流式状态不同步”很重要。
- 为什么流式 UI 更新和最终落库要拆开。
- 为什么高频 stream chunk 要用 rAF 合并更新，长会话要做渲染窗口。
- 为什么 AI 流式监控不能只看 HTTP 总耗时，而要拆 TTFT、Stall、TTLB。
- 为什么 Monitor SDK 可以作为 Agent 的工具输入，形成“监控采集 -> AI 分析 -> 排障建议”闭环。
- 为什么聊天记录适合 IndexedDB，而配置适合 localStorage。
- 为什么 MCP 适配层能降低未来接入新工具生态的成本。
- 为什么手动分包要拆 Markdown 高亮依赖。

## 已知限制

- API Key 当前存储在 localStorage，只适合本地学习和 Demo，不适合生产环境。
- Responses API 适配层当前覆盖文本输出和 function call 核心事件，未覆盖所有内置工具事件。
- 工具系统目前只做了本地 mock，真实生产需要服务端授权、审计日志和更细粒度权限策略。
- 本地知识库当前是关键词检索，没有接向量索引和 rerank。
- SDK 当前可运行源码仍由 `src/monitor-sdk` 维护，`packages/sky-monitor-sdk` 是后续独立构建和发布的包边界。
- 还没有浏览器端 e2e 测试，后续可以补 Playwright 覆盖发送消息、停止生成、工具确认和多标签同步。
