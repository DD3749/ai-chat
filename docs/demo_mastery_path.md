# AI Chat Demo 完全掌握路线

本文是当前 AI Chat Demo 的唯一学习入口。目标不是背项目介绍，也不是堆砌术语，而是做到：能运行、能追踪、能修改、能排错、能解释设计取舍，并能诚实回答三轮前端技术面试中的连续追问。

生产级升级暂不执行。只有完成本文末尾的“Demo 毕业门槛”，才进入独立的生产级版本。

## 1. 固定版本与恢复方式

当前 Demo 已建立不可变基线：

| 项目 | 值 |
| --- | --- |
| 冻结分支 | `main` |
| Git 标签 | `v1.0.0-demo` |
| 学习分支 | `study/demo-mastery` |

公开仓库不提交 `node_modules`、`dist`、日志和环境变量；依赖版本由 `package-lock.json` 保存。

基线验证结果：

- `npm run test`：12 项测试全部通过。
- `npm run lint`：通过。
- `npm run build`：TypeScript 与 Vite 构建通过。

以后即使学习分支改坏，也不要覆盖或重写 `main` 和 `v1.0.0-demo`。需要一份全新的原版时，在项目父目录执行：

```powershell
git worktree add ../ai-chat-demo-restore v1.0.0-demo
Set-Location ../ai-chat-demo-restore
npm install
npm run dev
```

## 2. “完全掌握”的定义

每个模块必须依次达到四层，不能只停留在“看懂了”：

1. **运行层**：能操作功能，并在 DevTools 中看到状态、存储和网络变化。
2. **追踪层**：能从 UI 事件一路指出组件、Store、Service、浏览器 API 和数据落点。
3. **实现层**：能脱离原代码写出核心逻辑，能完成小需求并补测试。
4. **答辩层**：能解释为什么这样设计、哪里有风险、替代方案是什么、生产环境如何升级。

学习每个函数时固定回答六个问题：

- 输入是什么？
- 输出是什么？
- 修改了什么状态？
- 产生了什么副作用？
- 失败和中断时会怎样？
- 为什么不采用另一个常见方案？

## 3. 当前 Demo 的真实边界

面试时必须严格区分“真实运行代码”和“规划”。不能把后续文档写成已经完成的功能。

| 能力 | 当前 Demo 的真实实现 | 当前没有实现的生产能力 |
| --- | --- | --- |
| 多模型对话 | 浏览器通过 `llmClient` 适配 Ollama、OpenAI Chat Completions、OpenAI Responses 和 DeepSeek 兼容接口 | 统一服务端 LLM Proxy、服务端密钥、限流、配额和熔断 |
| 流式协议 | `fetch + ReadableStream + TextDecoder`，支持 SSE/JSONL、半包缓冲和 Tool Call delta 聚合 | 服务端 SSE Relay、心跳、上游降级和分布式追踪 |
| 设置存储 | Zustand `persist` 将设置保存到 `localStorage` | 生产环境不能在浏览器保存模型 API Key |
| 会话存储 | IndexedDB 保存会话和消息，BroadcastChannel 通知其他标签页刷新 | 登录用户、云端数据库、Workspace 隔离和冲突版本控制 |
| 本地知识库 | 文本文件校验、1 MB 限制、切片、关键词匹配、引用上下文和 IndexedDB | PDF/Word 服务端解析、Embedding、向量库、Hybrid Search、Rerank |
| Tool Calling | 本地工具注册表、参数解析、Schema 校验、用户允许/拒绝、最大轮数和递归闭环 | 服务端工具执行、RBAC、二次授权、执行审计和幂等控制 |
| MCP | MCP Tool Schema 到项目 ToolDefinition 的适配 | 真实 MCP Client 连接、`tools/list` 和 `tools/call` 网络链路 |
| Agent Trace | 当前页面内记录检索、生成、授权和工具执行状态 | 后端 Trace ID、日志平台和跨服务链路追踪 |
| Monitor SDK | 浏览器内插件化采集 Error、Performance、HTTP、Route、轻量 Replay 和 AI Stream 指标 | 真实 Report Server、告警平台、租户级采样和 rrweb 完整回放 |
| 长会话 | 请求上下文保留最近 10 条，渲染保留最近 160 条，流式 UI 使用 rAF 合并更新 | 真正虚拟列表、消息服务端分页和超长 Markdown Worker 渲染 |
| 生产安全契约 | `productionPolicy.ts` 提供白名单、预算校验、安全 Payload 和审计脱敏纯函数，并有单测 | 它尚未接入真实后端接口，也不构成实际生产安全边界 |

## 4. 代码地图

先记住系统的主干，不要一上来钻进 600 行的 `ChatPage.tsx`。

```text
main.tsx
  -> App.tsx
     -> 路由 / 会话初始化 / Monitor SDK 初始化
     -> Sidebar.tsx
     -> ChatPage.tsx
        -> Zustand Stores
        -> IndexedDB Services
        -> Knowledge Services
        -> llmClient
           -> streamParser
           -> AI Stream Metrics
        -> Tool Registry / Validation / MCP Adapter
        -> ChatMessage.tsx
```

模块职责：

| 模块 | 首要文件 | 重点 |
| --- | --- | --- |
| 启动与路由 | `src/main.tsx`、`src/App.tsx` | React 挂载、懒加载、Effect 生命周期、路由 |
| 类型契约 | `src/types/index.ts` | Message、Conversation、Settings、ToolCall |
| 状态管理 | `src/stores/*.ts` | Selector、不可变更新、异步 Action、Store 外读取 |
| 会话持久化 | `src/services/db.ts` | IndexedDB 表结构和最终态写入 |
| 对话编排 | `src/pages/ChatPage.tsx` | handleSend、generateReply、授权 Promise、Abort、rAF |
| 模型网络层 | `src/services/llmClient.ts` | Provider 分流、请求体、ReadableStream、指标 |
| 流式解析 | `src/services/streamParser.ts` | 半包、SSE/JSONL、Tool Call delta 聚合 |
| 知识库 | `knowledgeBase.ts`、`knowledgeDb.ts`、`knowledgeStore.ts` | 上传、切片、检索、引用、持久化 |
| 工具系统 | `toolsRegistry.ts`、`toolValidation.ts`、`mcpAdapter.ts` | 定义、校验、执行、协议适配 |
| 展示层 | `ChatMessage.tsx`、`Sidebar.tsx`、`SettingsPage.tsx` | Markdown 白名单、导航和设置交互 |
| 监控 SDK | `src/monitor-sdk/*`、`monitorStore.ts` | 核心、插件、传输、指标、业务联动 |
| 质量门禁 | `tests/core.test.ts`、配置文件 | 单测、Lint、类型检查、构建 |

## 5. 正确的资料阅读顺序

现有文档有重复内容，不要从头到尾同时读五份。

1. 先读本文，只建立地图和学习顺序。
2. 读 `README.md`，完成一次功能巡检。
3. 按本文阶段阅读对应源码。
4. 遇到基础链路不理解时，查 `PROJECT_MASTERY_GUIDE.md` 对应章节。
5. 需要逐段对照实现时，查 `project_full_architecture_guide.md`。
6. Demo 全部掌握后，才读 `campus_interview_playbook.md` 和 `interview_guide_ai_chat.md` 做表达训练。
7. `production_upgrade_roadmap.md`、`future_upgrade_plan.md` 暂时只作为待办，不进入当前学习阶段。

发生文档与代码不一致时，优先级固定为：

```text
v1.0.0-demo 源码 > tests/core.test.ts > README > 学习文档 > 生产规划文档
```

## 6. 分阶段学习路线

### 阶段 0：跑通并观察 Demo

必读：

- `package.json`
- `vite.config.ts`
- `README.md`

操作：

```powershell
npm run dev
npm run test
npm run lint
npm run build
```

在浏览器中完成：

- 新建、切换和删除会话。
- 切换 Provider 和模型设置。
- 发送消息、观察流式输出并停止生成。
- 上传文本知识文件、提问并观察命中片段。
- 触发工具调用，分别选择允许和拒绝。
- 查看 Agent Trace 和 Monitor 数据。
- 打开两个标签页，观察会话同步。

同时打开 DevTools：

- Network：观察请求、流式 Response 和 Abort。
- Application：找到 `ai-chat-settings`、会话 IndexedDB、知识库 IndexedDB、监控队列。
- Performance/React Profiler：观察流式期间组件更新。

通过标准：不用文档也能完整演示每个功能，并能说出数据存在哪里。

### 阶段 1：React、TypeScript 与启动链路

阅读顺序：

1. `src/main.tsx`
2. `src/App.tsx`
3. `src/types/index.ts`
4. `src/components/Sidebar.tsx`
5. `src/pages/SettingsPage.tsx`

必须掌握：

- `createRoot` 如何挂载应用。
- BrowserRouter、Routes、Route、useParams、useNavigate 的职责。
- `lazy + Suspense` 为什么能拆页面 Chunk。
- App 中两个 Effect 分别负责会话同步和 Monitor SDK 生命周期。
- TypeScript 联合类型、接口和可选字段如何约束消息协议。
- 组件为什么使用 Store selector，而不是订阅整个 Store。

动手任务：

- 画出从 `main.tsx` 到 ChatPage 的启动时序图。
- 不看源码写出 `Message`、`Conversation`、`ToolCall` 的核心字段。
- 用 React Profiler 比较精准 selector 与订阅整个 Store 的更新范围。

通过标准：能从地址栏 `/chat/:id` 一路讲到当前会话如何被选中。

### 阶段 2：Zustand 状态管理

阅读顺序：

1. `src/stores/settingStore.ts`
2. `src/stores/chatStore.ts`
3. `src/stores/knowledgeStore.ts`
4. `src/stores/monitorStore.ts`
5. `src/services/llmClient.ts` 中 `useSettingStore.getState()` 的使用处

必须掌握：

- `create`、`set`、`get` 分别做什么。
- 组件中的 selector 如何做到精准订阅。
- 对象、数组和嵌套消息为什么必须不可变更新。
- 异步 Action 为什么可以直接写成 `async`。
- Service 层为什么不能调用 React Hook，而要用 `useStore.getState()`。
- 设置为什么适合 `persist + localStorage`，聊天和知识文件为什么适合 IndexedDB。
- `updateLatestMessage` 与 `persistLatestMessage` 为什么分成实时态和最终持久态。

动手任务：

- 不看源码写出一个带 selector、异步 Action 和不可变数组更新的 Store。
- 给会话增加一个“重命名”练习，贯通 Store 与 DB，并补测试或验证步骤。
- 制造一次错误的原地数组修改，用 Profiler 或 UI 行为说明问题，再修复。

通过标准：能逐行讲清 `chatStore` 的任意 Action，并能说明它的状态变化与副作用顺序。

### 阶段 3：IndexedDB 与多标签同步

阅读顺序：

1. `src/services/db.ts`
2. `src/services/knowledgeDb.ts`
3. `src/stores/chatStore.ts`
4. `src/App.tsx`

必须掌握：

- IndexedDB 为什么比 localStorage 更适合结构化会话和文件片段。
- 数据库版本、Object Store、Key Path 和事务的基本概念。
- 为什么 Store 先/后写 DB 的顺序会影响失败一致性。
- BroadcastChannel 只传 `DB_UPDATED`，另一个标签页为什么重新读取 DB。
- 当前方案是“通知后全量刷新”，有什么成本和冲突风险。

动手任务：

- 在 DevTools 中定位会话、消息、文件元数据和 Chunk。
- 打开两个标签页，新建和删除会话，画出 BroadcastChannel 时序。
- 模拟 DB 写入失败，说明 UI 与持久化可能出现的状态。

通过标准：能回答“为什么不把全部会话存在 localStorage”和“两个标签同时修改怎么办”。

### 阶段 4：发送消息与流式协议

阅读顺序：

1. `ChatPage.tsx` 的 `handleSend`
2. `ChatPage.tsx` 的 `generateReply`
3. `src/services/llmClient.ts`
4. `src/services/streamParser.ts`
5. `tests/core.test.ts` 的前三类流式测试

完整调用链：

```text
Enter / 发送按钮
  -> handleSend
  -> 知识库检索并构造 System Message
  -> addMessage(user)
  -> generateReply
  -> addMessage(assistant placeholder)
  -> llmClient.chat
  -> Provider 分流
  -> fetch + ReadableStream
  -> TextDecoder + splitStreamChunk
  -> 协议解析和 Tool Call 聚合
  -> onUpdate
  -> requestAnimationFrame 合并 Store 更新
  -> persistLatestMessage 最终落库
```

必须掌握：

- TCP/HTTP 分片为什么不等于一条完整 SSE 事件。
- `TextDecoder(..., { stream: true })` 的意义。
- 为什么必须保留 `buffer`，以及结束时如何处理残片。
- OpenAI Chat Completions、Responses 与 Ollama JSONL 的差异。
- Tool Call 的 name/arguments 为什么可能分多个 delta 到达。
- AbortController 如何从按钮传到 fetch。
- 为什么流式每个 Chunk 不直接触发一次完整 React 更新和 IndexedDB 写入。

动手任务：

- 不看源码手写 `splitStreamChunk(previous, chunk)`。
- 为“一个 JSON 被拆成三段”增加单测。
- 为 Abort、HTTP 非 2xx、空 Response Body 分别说明处理路径。
- 画出三种 Provider 请求体与响应解析的差异表。

通过标准：面试官任意给出半包示例，都能写出正确缓冲逻辑；能从 Stop 按钮追到网络中断。

### 阶段 5：React 渲染与交互性能

阅读顺序：

1. `ChatPage.tsx` 中 selector、useMemo、rAF 更新和自动滚动
2. `src/components/ChatMessage.tsx`
3. `src/pages/ChatPage.css`
4. `vite.config.ts`

必须掌握：

- `requestAnimationFrame` 如何把高频 Chunk 合并到浏览器绘制节奏。
- `pendingAssistantUpdateRef` 为什么适合保存不触发渲染的临时值。
- 用户向上滚动后为什么应关闭自动吸底。
- 当前“只渲染最近 160 条”是裁剪，不是真正虚拟列表。
- 最近 10 条请求上下文和最近 160 条渲染消息解决的是不同问题。
- Markdown 元素白名单与禁用原始 HTML的安全意义。
- 路由懒加载和 vendor 分包分别解决什么问题。

动手任务：

- 在 Profiler 中比较 rAF 合并前后的更新频次，先预测再验证。
- 构造超过 160 条消息，观察隐藏提示和 DOM 数量。
- 手动向上滚动后继续生成，验证页面不会强制拉到底部。

通过标准：能区分网络吞吐、状态更新频率、React Render 和 DOM 绘制四个不同层面。

### 阶段 6：文件上传与本地 RAG

阅读顺序：

1. `src/services/knowledgeBase.ts`
2. `src/services/knowledgeDb.ts`
3. `src/stores/knowledgeStore.ts`
4. `ChatPage.tsx` 的上传处理和 `handleSend` 检索部分
5. 知识库相关单测

完整链路：

```text
input[type=file]
  -> 文件类型和 1 MB 大小校验
  -> file.text()
  -> splitKnowledgeText(chunkSize=900, overlap=120)
  -> IndexedDB 保存文件元数据与 Chunks
  -> 提问时 tokenizeQuery
  -> 关键词命中、评分、Top 4
  -> buildKnowledgeContext
  -> System Message 注入模型上下文
```

必须掌握：

- Chunk Size 与 Overlap 的作用和代价。
- 当前评分公式、Stop Words、中文与英文分词的局限。
- 为什么不能把整份文件直接塞入 Prompt。
- 引用上下文为什么要求“依据不足时明确说明”。
- 本地关键词检索为什么不能冒充向量 RAG。

动手任务：

- 手工计算一个 Query 对三个 Chunk 的分数。
- 测试空文件、超大文件、不支持扩展名和无命中查询。
- 调整 Chunk Size/Overlap，比较 Chunk 数量与命中效果。

通过标准：能完整解释“上传文件”不是 RAG 的全部，并能诚实说明当前检索质量上限。

### 阶段 7：Tool Calling、权限弹窗与 MCP Adapter

阅读顺序：

1. `src/services/toolsRegistry.ts`
2. `src/services/toolValidation.ts`
3. `ChatPage.tsx` 的 `requestToolApproval`、`settleToolApproval` 和 `generateReply`
4. `src/services/mcpAdapter.ts`
5. 工具与 MCP 相关单测

完整闭环：

```text
模型返回 Tool Call
  -> 聚合 name / arguments
  -> parseToolArguments
  -> validateToolArguments
  -> Promise 暂停，显示权限确认弹窗
  -> 用户允许或拒绝
  -> 执行本地 Handler
  -> 追加 role=tool 消息
  -> generateReply(toolRound + 1)
  -> 模型根据工具结果生成最终回答
```

必须掌握：

- 模型输出为什么永远是不可信输入。
- JSON 解析、Schema 校验、工具白名单和用户授权分别防什么风险。
- Promise resolver 如何把弹窗选择返回给异步生成流程。
- 为什么设置 `MAX_TOOL_CALL_ROUNDS`。
- 拒绝工具后为什么仍然要产生 Tool Message。
- MCP Adapter 当前只负责协议数据转换，不等于已经连接 MCP Server。

动手任务：

- 分别验证未知工具、非法 JSON、缺少必填参数、错误类型、允许、拒绝和轮数触顶。
- 不看源码写出最小 Tool Calling 递归闭环。
- 新增一个只读本地工具，并补参数校验测试。

通过标准：能够从模型 delta 一直讲到最终自然语言回答，并指出所有信任边界。

### 阶段 8：Sky Monitor SDK 与 AI Chat 联动

阅读顺序：

1. `src/monitor-sdk/types.ts`
2. `src/monitor-sdk/core.ts`
3. `src/monitor-sdk/plugins.ts`
4. `src/monitor-sdk/httpUtils.ts`
5. `src/monitor-sdk/transport.ts`
6. `src/monitor-sdk/aiStreamMetrics.ts` 和 `aiStreamTrace.ts`
7. `src/monitor-sdk/analytics.ts`
8. `src/stores/monitorStore.ts`
9. `src/App.tsx` 初始化逻辑
10. `toolsRegistry.ts` 的 `get_monitor_snapshot`

必须掌握：

- SDK Core 与 Plugin 的职责边界。
- 为什么 SDK 不依赖 React，React 只是宿主。
- fetch/XHR 劫持如何避免递归采集和泄漏敏感 Header。
- sendBeacon、fetch keepalive、内存队列、IndexedDB 队列各自解决什么问题。
- TTFT、TTLB、Chunk Count、Stall、Max Gap 分别衡量什么体验。
- Monitor Snapshot 如何通过 Tool Calling 进入模型上下文。
- 当前轻量 Replay 与 rrweb 完整回放的区别。

动手任务：

- 制造一个请求失败和一个长 Chunk Gap，观察 Monitor 事件。
- 断网后触发上报，检查离线队列；恢复网络后观察 Flush 行为。
- 调用 `get_monitor_snapshot`，追踪从工具到 SDK Snapshot 再回到模型的路径。
- 写出一个最小自定义 Monitor Plugin。

通过标准：能说明 AI 应用为什么不能只监控 HTTP 200，并能解释 Chat 与 SDK 联动的实际价值。

### 阶段 9：当前生产思想，但不升级生产代码

阅读：

- `src/services/productionPolicy.ts`
- 对应单测
- `docs/interview_production_grade_dual_project.md` 中“当前已实现”部分

必须掌握：

- 浏览器保存 API Key 的风险。
- 前端允许任意 `baseUrl` 为什么会扩大安全风险。
- 模型白名单、Token Budget、工具风险分级和审计脱敏分别解决什么问题。
- 纯函数安全契约与真实服务端安全边界的区别。
- Prompt Injection、XSS、越权工具和敏感数据上报的风险入口。

通过标准：能先承认当前 Demo 的限制，再给出清晰、可落地但不过度设计的生产方案。

### 阶段 10：测试、调试和工程质量

阅读：

- `tests/core.test.ts`
- `eslint.config.js`
- `tsconfig*.json`
- `vite.config.ts`

必须掌握：

- 为什么流式解析、工具参数、RAG 切片和脱敏逻辑适合单元测试。
- 当前 12 项测试覆盖了什么，没有覆盖什么。
- Unit、Component、Integration、E2E 的边界。
- TypeScript、ESLint、Build 各自能发现什么问题。
- 为什么真实 API 不适合直接作为稳定的 CI 测试依赖。

最终质量命令：

```powershell
npm run test
npm run lint
npm run build
```

通过标准：收到一个 Bug 时，能先复现、缩小范围、增加失败测试、修复，再跑完整质量门禁。

## 7. 项目之外必须同步补齐的前端基本功

一个项目不能替代完整前端基础。学习时把项目代码作为例子，但下面每项还要能脱离项目回答。

| 基础领域 | 必须掌握 | 项目中的落点 |
| --- | --- | --- |
| JavaScript | 作用域、闭包、原型、this、Promise、事件循环、异常 | 异步 Action、流式循环、授权 Promise、定时与任务调度 |
| TypeScript | 联合类型、泛型、类型收窄、unknown、接口设计 | Message、Provider、Tool Schema、Monitor Event |
| React | Render、State、Effect、Ref、Memo、Callback、受控组件 | ChatPage 流式更新、滚动、路由、弹窗 |
| CSS | 盒模型、布局、层叠、响应式、滚动容器、可访问状态 | Chat 页面、侧边栏、弹窗、消息布局 |
| 浏览器 | DOM、Web Storage、IndexedDB、BroadcastChannel、rAF | 持久化、跨标签同步、流式 UI 合并 |
| 网络 | HTTP、CORS、SSE、Fetch Stream、Abort、代理 | llmClient 和 Vite Ollama Proxy |
| 安全 | XSS、CSRF、密钥、输入校验、权限、脱敏 | Markdown、Tool Calling、Production Policy、Monitor HTTP |
| 工程化 | 模块边界、测试、构建、分包、版本控制 | Services、Stores、Tests、Vite、Demo Tag |
| 算法与编码 | 数组、字符串、Map/Set、队列、递归、复杂度 | Tool delta 聚合、RAG 检索、递归 Agent |

## 8. 三轮技术面试训练方式

### 第一轮：基础与编码

重点：

- JavaScript、TypeScript、React、CSS、浏览器和网络基础。
- 手写 SSE 半包缓冲、不可变更新、简单 Store、Promise 控制弹窗。
- 从 Zustand selector、IndexedDB、AbortController 等项目代码落回基础原理。

合格标准：不依赖项目话术，能写、能解释边界情况、能分析复杂度。

### 第二轮：项目深挖与工程能力

重点：

- 完整发送链路、三种协议解析、Tool Calling、RAG、Monitor SDK。
- 性能、异常、中止、最终一致性、测试覆盖和调试过程。
- 面试官修改一个条件后，能现场调整方案，而不是背固定答案。

合格标准：随机抽一个模块，能从 UI、状态、网络、存储、测试五个层面连续回答。

### 第三轮：架构与生产思想

重点：

- 当前 Demo 的真实限制。
- 安全边界、用户隔离、成本控制、可观测性和故障处理。
- 为什么先做某项、哪些暂时不做、替代方案和演进路径。
- AI Chat 与 Monitor SDK 如何形成诊断闭环，而不是两个不相关的项目。

合格标准：不夸大完成度，能以风险、成本和收益做技术决策。

## 9. Demo 毕业门槛

以下条件必须全部满足，才创建生产级分支：

- [ ] 能从零启动 Demo，并完成所有主要功能演示。
- [ ] 能闭卷画出启动、发送、RAG、Tool Calling、监控五条链路。
- [ ] 能在 3 分钟内定位任意核心功能的组件、Store、Service 和数据落点。
- [ ] 能闭卷写出 SSE Buffer、Zustand 不可变更新和 Tool Calling 最小闭环。
- [ ] 能独立完成至少三个小改动，并为核心逻辑增加测试。
- [ ] 能复现并解释 Abort、半包、工具拒绝、RAG 无命中和离线队列场景。
- [ ] 能逐条说明当前 Demo 与商业生产级之间的边界。
- [ ] `npm run test`、`npm run lint`、`npm run build` 全部通过。
- [ ] 完成一面、二面、三面各一次模拟，并整理所有答不出的追问。
- [ ] 第二轮复盘时能够独立回答第一次不会的问题，而不是再次背答案。

通过后，生产版本从冻结的 `main` 创建，而不是从做过练习的学习分支创建：

```powershell
git branch production main
git worktree add ../ai-chat-production production
```

## 10. 现在开始的第一课

当前只做启动链路，不碰生产文档：

1. 运行 `npm run dev`。
2. 浏览一遍首页、会话页和设置页。
3. 阅读 `package.json -> main.tsx -> App.tsx -> types/index.ts`。
4. 画出 `浏览器 -> main -> App -> Router -> ChatPage/SettingsPage`。
5. 逐个解释 App 中两个 Effect 的创建、依赖和清理过程。
6. 不看源码复述：应用启动后为什么能读取历史会话、为什么另一个标签页能收到更新、为什么页面路由能懒加载。

第一课的通过标准不是“读完”，而是能够离开代码把启动流程讲完整，并回到代码准确指出每一步的位置。
