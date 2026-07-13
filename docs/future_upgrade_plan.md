# AI Chat + Sky Monitor SDK 后期升级计划

这份文档用于规划当前项目后续怎么从“面试生产级”继续升级到“更接近真实商业生产级”的工程闭环。

当前项目已经具备：

- AI Chat：流式对话、RAG 本地知识库、Tool Calling、Agent Trace、MCP Adapter、生产安全契约。
- Sky Monitor SDK：插件化 SDK、Error/Performance/HTTP/Route/Replay 采样、AI SSE 指标、离线上报队列、AI Chat 联动诊断。

后续升级不要无脑堆功能，应该围绕三个目标：

1. **真实工程闭环**：前端、后端、监控、测试、部署能串起来。
2. **生产安全边界**：API Key、权限、审计、限流、脱敏有明确落点。
3. **面试表达增强**：每次升级都能对应一类高频追问。

## 优先级总览

推荐升级顺序：

1. 后端 SSE Proxy。
2. Monitor Report Server。
3. Playwright E2E。
4. SDK 独立包真实拆分。
5. 真实 RAG：embedding + vector DB + rerank。
6. rrweb Replay 真接入。
7. 用户 / workspace 权限系统。
8. CI/CD 与部署。

如果时间有限，优先做前 3 个。

## Phase 1：AI Chat 后端 SSE Proxy

### 为什么要做

当前本地 Demo 仍然允许前端直连模型，方便调试。但生产环境不能把 API Key 放浏览器，也不能让前端随便传 `baseUrl` 和 `model`。

### 要实现什么

新增一个后端代理服务：

```text
POST /api/ai/chat
```

职责：

- 服务端读取 OpenAI / DeepSeek API Key。
- 校验用户身份和 workspace。
- 校验模型白名单。
- 校验 prompt token 预算。
- 统一转发 Chat Completions / Responses API。
- 保持 SSE 流式返回。
- 记录审计日志。

### 前端怎么改

设置页里保留本地 Demo 模式，但新增生产模式：

```text
provider = production-proxy
baseUrl = /api/ai
```

`llmClient` 在生产模式下请求 `/api/ai/chat`，不再携带 API Key。

### 验收标准

- 前端请求里没有 API Key。
- 不允许任意模型名。
- SSE 可以正常流式输出。
- abort 后后端能停止上游请求。
- 审计记录里有 userId、workspaceId、model、token 估算、耗时。

### 面试怎么讲

> 本地 Demo 为了方便可以直连模型，但生产环境必须通过 SSE Proxy。服务端负责 API Key、模型白名单、限流、审计和成本控制，前端只负责交互和流式渲染。

## Phase 2：Monitor Report Server

### 为什么要做

当前 Monitor SDK 已经能采集事件，也有 sendBeacon / fetch fallback / IndexedDB 队列，但还没有真实服务端接收上报。

### 要实现什么

新增监控上报接口：

```text
POST /api/monitor/report
```

职责：

- 接收 SDK event。
- 校验 appId / env / sessionId。
- 做基础字段合法性检查。
- 持久化到本地 JSON、SQLite 或内存 mock store。
- 提供查询接口：

```text
GET /api/monitor/events
GET /api/monitor/summary
```

### 前端怎么改

SDK 初始化时传入：

```ts
skyMonitor.init({
  appId: 'ai-chat',
  dsn: '/api/monitor/report',
  plugins: [...]
});
```

### 验收标准

- 页面关闭时 sendBeacon 能上报。
- fetch fallback 能上报。
- 上报失败能进入 IndexedDB 队列。
- 恢复网络后能 flush。
- 监控 summary 能看到错误数、HTTP 请求数、TTFT、TTLB、Stall。

### 面试怎么讲

> SDK 不是只在本地 console 打日志，而是具备真实上报链路。弱网下先进入 IndexedDB 队列，恢复后再 flush，避免页面关闭和网络波动导致监控数据丢失。

## Phase 3：Playwright E2E

### 为什么要做

现在有核心单元测试，但缺少浏览器端主流程测试。大厂面试会问：你怎么保证流式对话、上传、工具弹窗不会坏？

### 要实现什么

新增 E2E 覆盖：

- 新建对话。
- 输入问题并发送。
- mock SSE 流式返回。
- 停止生成。
- 上传知识库文件。
- 检索命中展示。
- 工具权限弹窗允许 / 拒绝。
- Monitor SDK 面板出现 HTTP / AI stream 事件。

### 推荐做法

搭一个 mock server：

```text
/mock/chat-stream
/mock/tool-call-stream
/mock/error-stream
```

让 E2E 不依赖真实 OpenAI / Ollama。

### 验收标准

- CI 环境不用 API Key 也能跑。
- 流式输出能断言。
- 工具弹窗能断言。
- Monitor 面板能断言。
- abort 能断言。

### 面试怎么讲

> 流式和工具调用最容易在边界条件出问题，所以我用 mock SSE server 做 E2E，覆盖半包、工具调用、错误、中止等关键路径。

## Phase 4：SDK 独立包真实拆分

### 为什么要做

当前 `packages/sky-monitor-sdk` 已经有包骨架，但源码仍在 `src/monitor-sdk`，这是为了本地联动演示。后续可以真正拆成独立 package。

### 要实现什么

目录结构：

```text
packages/
  sky-monitor-sdk/
    src/
      core.ts
      plugins.ts
      transport.ts
      aiStreamMetrics.ts
      httpUtils.ts
      index.ts
    package.json
    tsconfig.json
```

构建：

```text
ESM
CJS
types
```

### AI Chat 怎么接

使用 workspace link：

```json
{
  "dependencies": {
    "@interview/sky-monitor-sdk": "workspace:*"
  }
}
```

### 验收标准

- SDK 包能单独 build。
- AI Chat 能从包导入 SDK。
- Tree-shaking 后只打进使用到的插件。
- 类型声明正常。

### 面试怎么讲

> 我把监控能力从业务项目里拆成独立 SDK 包，AI Chat 只是宿主之一。这样可以体现复用性、包边界和工程化能力。

## Phase 5：真实 RAG 升级

### 为什么要做

当前本地知识库是关键词检索，适合 Demo 和面试说明 RAG 最小闭环。生产级知识库需要 embedding、向量检索和引用溯源。

### 要实现什么

- 文件上传到服务端。
- 异步解析 PDF / Word / Markdown / CSV。
- chunk 切分，保存 heading、page、position。
- embedding 入库。
- vector search。
- keyword hybrid search。
- rerank。
- context compression。
- answer citation。

### 技术选型

轻量方案：

- SQLite + sqlite-vec
- 或 PostgreSQL + pgvector

更完整方案：

- Qdrant
- Milvus
- Pinecone

### 验收标准

- 同一问题能命中相关 chunk。
- 回答带文件名、页码、片段号。
- 没有依据时能回答“知识库中没有足够依据”。
- 不同用户 / workspace 的文件不能串库。

### 面试怎么讲

> RAG 的核心不是上传文件，而是检索质量、上下文预算和引用可信度。生产级会做 hybrid search、rerank 和 citation，避免模型编造来源。

## Phase 6：rrweb Replay 真接入

### 为什么要做

当前 ReplayPlugin 是轻量采样，用于证明事件矩阵思路。生产级可以接 rrweb，实现可回放的用户操作片段。

### 要实现什么

- 接入 rrweb。
- 支持采样率。
- 支持敏感 DOM mask。
- 只保存错误前后窗口。
- 限制最大事件数和最大体积。
- 与 monitor event 通过 sessionId / traceId 关联。

### 验收标准

- 报错事件能关联 replayId。
- Replay 不采集密码、token、手机号。
- 大页面不会无限增长。

### 面试怎么讲

> Replay 最大风险是隐私和体积，所以不能全量无脑录制。要做采样、脱敏、窗口化和权限控制。

## Phase 7：用户与 Workspace 权限

### 为什么要做

商业生产级一定要有用户隔离。会话、文件、监控事件、工具调用都必须属于某个 user / workspace。

### 要实现什么

数据模型增加：

```text
userId
workspaceId
role
permission
```

应用到：

- conversations
- knowledge files
- monitor events
- tool audit logs
- model quota

### 验收标准

- 用户只能看到自己的会话。
- 用户只能检索自己 workspace 的文件。
- monitor event 按 workspace 隔离。
- 高危工具需要权限。

### 面试怎么讲

> AI 应用的权限不只是页面权限，还包括模型权限、知识库权限、工具权限和监控数据权限。

## Phase 8：CI/CD 与部署

### 要实现什么

CI 流程：

```text
typecheck
lint
unit test
e2e test
build
```

部署：

- 前端静态部署。
- 后端 API 部署。
- 环境变量区分 dev / staging / prod。
- API Key 只存在服务端环境变量。

### 验收标准

- PR 自动跑检查。
- 无 API Key 的环境也能跑 mock 测试。
- build artifact 可部署。

### 面试怎么讲

> 项目能不能上线，不只看功能，还要看测试、环境隔离、密钥管理和自动化部署。

## 推荐执行顺序

如果你接下来真的继续做，建议这样排：

1. **先做 Playwright E2E**：成本低，面试价值高。
2. **再做 Monitor Report Server**：让 SDK 闭环完整。
3. **再做 AI Chat SSE Proxy**：解决 API Key 和生产安全边界。
4. **再拆 SDK 包**：提升工程化质感。
5. **最后做真实 RAG / rrweb / 权限系统**：这几个工作量更大。

## 每阶段完成后的简历增强点

### 完成 E2E 后

可以写：

> 使用 Playwright + Mock SSE Server 覆盖流式对话、工具授权、知识库上传和监控采集主链路，提升 AI 应用关键交互的回归稳定性。

### 完成 Report Server 后

可以写：

> 搭建 Monitor Report Server，接收 SDK 上报的错误、HTTP、Replay 和 AI SSE 指标，并支持弱网离线队列恢复上报。

### 完成 SSE Proxy 后

可以写：

> 设计服务端 LLM SSE Proxy，统一管理模型 API Key、模型白名单、token 预算、限流和审计日志，避免浏览器暴露敏感密钥。

### 完成 SDK 独立包后

可以写：

> 将监控能力拆分为独立 SDK package，通过 tsup 输出 ESM/CJS/types，支持插件按需引入和 AI Chat 本地 workspace 联调。

## 最终目标

最终项目可以升级成：

> 面向 AI 应用研发的工程化工作台：前端提供多模型对话、RAG、Tool Calling 和 Agent Trace；监控 SDK 提供错误、HTTP、Replay 和 AI SSE 指标采集；服务端提供 LLM Proxy、Report Server、权限隔离、审计和成本控制，形成“对话 -> 工具 -> 监控 -> 诊断 -> 优化”的闭环。
