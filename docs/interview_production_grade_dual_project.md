# AI Chat + Sky Monitor SDK 面试生产级说明

这份文档说明两个项目如何补到“面试生产级”。这里的生产级不是完整商业 SaaS，而是：关键链路有真实代码，生产风险有清晰边界，三轮技术面追问时能讲实现、讲取舍、讲商业落地路径。

## 一、两个项目的定位

### AI Chat

AI Chat 是智能分析工作台，负责：

- 多模型流式对话。
- 本地知识库检索。
- Tool Calling 权限确认。
- Agent Trace。
- MCP 工具适配。
- 读取监控快照并让模型辅助诊断。

### Sky Monitor SDK

Sky Monitor SDK 是可观测性采集底座，负责：

- 错误采集。
- 性能采集。
- HTTP 请求采集。
- AI SSE 流式指标采集。
- Replay 轻量采样。
- 弱网离线上报。
- 向 AI Chat 暴露监控快照。

组合后形成：

```text
用户操作 / 模型请求 / 工具调用
        |
        v
Sky Monitor SDK 采集错误、HTTP、SSE、Replay
        |
        v
AI Chat 通过 Tool Calling 获取 monitor snapshot
        |
        v
模型结合 Agent Trace / 知识库 / 监控事件生成诊断建议
```

## 二、AI Chat 已补的面试生产级能力

### 1. 服务端代理安全契约

代码：`src/services/productionPolicy.ts`

已实现：

- 模型白名单。
- prompt token 预算估算。
- 最大消息数限制。
- workspace 必填校验。
- banned tool 与 high risk tool 策略。
- 构造不包含 API Key / baseUrl 的安全代理 payload。
- 生成审计记录并脱敏 email、手机号、Bearer token、JWT、OpenAI 风格 key。

面试讲法：

> 当前 Demo 仍可直连模型方便本地演示，但生产级必须通过服务端代理。前端只传 provider/model/messages/tools，API Key、baseUrl、模型白名单、限流、审计都由服务端控制。

### 2. RAG 生产路径

当前已实现本地知识库最小闭环：

- 文件上传。
- IndexedDB 持久化。
- chunk 切片。
- 关键词检索。
- 引用片段注入。

生产级路线：

- 文件上传到对象存储。
- 服务端异步解析 PDF / Word / Markdown / CSV。
- chunk + embedding。
- 向量检索 + keyword hybrid + rerank。
- 引用溯源和权限隔离。

### 3. Tool Calling 安全治理

当前已实现：

- 工具注册表。
- 参数 schema 校验。
- 用户权限确认弹窗。
- 最大工具轮数。
- `get_monitor_snapshot` 工具读取监控快照。

生产级路线：

- 工具注册表迁移到服务端。
- 高危工具服务端二次授权。
- 工具执行审计。
- MCP Server 接入。

## 三、Sky Monitor SDK 已补的面试生产级能力

### 1. 插件化架构

代码：`src/monitor-sdk/core.ts`、`src/monitor-sdk/plugins.ts`

已实现插件：

- `SessionPlugin`
- `ErrorPlugin`
- `PerformancePlugin`
- `HttpPlugin`
- `RoutePlugin`
- `ReplayPlugin`

面试讲法：

> SDK 核心不依赖 React，React 只是宿主。SDK 通过统一 capture 入口收敛事件，插件按需挂载，后续拆成 npm package 后可以 tree-shaking。

### 2. HTTP 与敏感信息脱敏

代码：`src/monitor-sdk/httpUtils.ts`

已实现：

- fetch 劫持。
- XHR 劫持。
- URL query 脱敏。
- header 脱敏。
- 请求耗时、状态码、错误采集。

面试讲法：

> 前端监控 SDK 必须采 HTTP，但不能把 token、cookie、authorization、api key 原样上报，所以采集前需要脱敏。

### 3. AI SSE 流式指标

代码：`src/monitor-sdk/aiStreamMetrics.ts`、`src/services/llmClient.ts`

已实现：

- TTFT。
- TTLB。
- chunk count。
- byte count。
- stall count。
- max chunk gap。
- completed / failed / aborted 状态。

面试讲法：

> AI 流式场景下，用户体验不由 HTTP 总耗时决定，而由首 token、是否持续输出、是否中途卡顿决定。

### 4. 弱网上报与离线队列

代码：`src/monitor-sdk/transport.ts`

已实现：

- `sendBeacon`。
- `fetch keepalive` fallback。
- 内存队列。
- IndexedDB 持久化队列。

生产级路线：

- Report Server 接收上报。
- 批量合并上报。
- 指数退避重试。
- 采样率和租户级限流。

### 5. 独立包边界

代码：`packages/sky-monitor-sdk`

已补：

- package skeleton。
- tsup build contract。
- ESM/CJS/types exports。

面试讲法：

> 当前为了联动演示，源码还放在 ai-chat 仓库；但已经规划 package 边界，真实发布时可迁移到 packages/sky-monitor-sdk 并通过 workspace link 给 ai-chat 使用。

## 四、三轮面试怎么讲

### 一面

讲基础实现：

- React + Zustand selector。
- IndexedDB。
- SSE chunk 解析。
- Tool Calling 参数校验。
- SDK 插件接口。
- fetch/XHR 劫持。
- sendBeacon。

### 二面

讲工程难点：

- SSE 半包和 tool call delta 聚合。
- rAF 合并流式 UI 更新。
- 长会话 DOM 压力。
- RAG context budget。
- TTFT / TTLB / Stall 的意义。
- HTTP 脱敏和 Replay 隐私风险。
- Tool Calling 为什么不能信模型输出。

### 三面

讲架构价值：

- AI Chat 不是调 API，而是 AI 应用工作台。
- Monitor SDK 不是埋点玩具，而是 AI 应用可观测性底座。
- 监控事件可以成为 Agent 的工具输入，形成自动诊断闭环。
- 商业生产级需要服务端代理、用户隔离、成本控制、审计、告警、脱敏和权限治理。

## 五、还能继续补的商业生产级能力

优先级从高到低：

1. AI Chat 服务端代理 mock：`/api/ai/chat` SSE relay。
2. Monitor Report Server mock：`/api/monitor/report`。
3. Playwright e2e：上传文件、工具授权、监控面板、停止生成。
4. rrweb 真接入：支持采样率、敏感 DOM mask、错误前后窗口录制。
5. RAG 服务端 mock：embedding 入库、向量检索、rerank。
6. 用户与 workspace 权限模型。
7. CI/CD：typecheck、lint、unit、e2e、build。

## 六、简历最终组合描述

> 设计并实现 AI Agent Chat Workbench 与 Sky Monitor SDK 双项目联动：Chat 侧支持多模型流式对话、RAG、Tool Calling、Agent Trace 和 MCP 适配；SDK 侧支持错误、性能、HTTP、Replay 和 AI SSE 流式指标采集，并通过 sendBeacon/fetch/IndexedDB 构建弱网上报链路。两者通过 `get_monitor_snapshot` 工具打通，使模型可读取监控快照辅助诊断首 token 慢、流式卡顿、工具调用失败等问题，形成“监控采集 -> AI 分析 -> 工具化排障”的研发闭环。
