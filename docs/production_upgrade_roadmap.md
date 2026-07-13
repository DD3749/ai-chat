# AI Chat 生产级升级路线图

这份文档用于规划当前 AI Chat 项目从“前端 Agent Demo / 面试项目”继续升级到“可生产化落地的 AI 应用工作台”。当前项目已经具备流式对话、Tool Calling、文件上传、本地知识库、Agent Trace、MCP Adapter 等核心能力；后续重点是把能力从浏览器本地演示，推进到服务端安全边界、真实知识库、真实工具生态、可观测性、测试体系和部署体系。

## 一、生产级目标

生产级不是把功能堆满，而是让系统在真实用户、真实数据、真实成本、真实故障下仍然可控。

核心目标：

- API Key 不暴露在浏览器。
- 用户、会话、知识库、工具调用有权限隔离。
- 大模型请求有鉴权、限流、审计、成本控制。
- 文件上传有安全扫描、异步解析、状态追踪。
- RAG 不只做关键词检索，而是支持向量检索、rerank、引用溯源。
- Tool Calling 不只执行本地 mock，而是接入服务端工具和 MCP Server。
- 流式响应、工具执行、检索链路都有 trace 和日志。
- 有 e2e、集成测试、CI/CD 和灰度发布能力。

## 二、推荐总体架构

```text
Browser
  React / Zustand / IndexedDB cache
  SSE streaming renderer
  Tool permission UI
  Agent Trace UI
        |
        v
Backend API Gateway
  Auth / RBAC
  Rate limit
  Cost quota
  Request audit
  SSE relay
        |
        +--> LLM Provider Adapter
        |      OpenAI / DeepSeek / Ollama / Other
        |
        +--> RAG Service
        |      File parser / Chunker / Embedding / Vector DB / Rerank
        |
        +--> Tool Service
        |      Internal tools / MCP client / Permission policy
        |
        +--> Observability
               Logs / Metrics / Traces / Error tracking
```

前端继续负责交互、流式渲染、用户确认和轻量缓存；服务端负责安全边界、密钥、权限、真实工具执行、索引构建和审计。

## 三、阶段规划

### Phase 1：服务端代理与安全边界

目标：把浏览器直连模型改成服务端代理。

需要实现：

- 新增 `/api/ai/chat`，前端不再直接请求 OpenAI / DeepSeek。
- 服务端持有 provider API Key，浏览器只携带登录态。
- 后端校验 `provider`、`model`、`apiMode`，禁止前端传任意 `baseUrl`。
- 服务端转发 SSE，保持当前前端流式体验。
- 增加单用户请求频率、单日 token、单会话上下文长度限制。
- 记录请求审计日志：用户、模型、token 用量、耗时、是否调用工具。

面试可讲点：

- 为什么 API Key 不能放 localStorage。
- 如何做 SSE relay。
- 如何防 SSRF、越权模型调用和成本失控。

### Phase 2：用户系统与权限模型

目标：让会话、文件、工具都有 owner 和权限边界。

需要实现：

- 用户登录：可以先用 NextAuth、Clerk、Auth.js 或自建 JWT。
- 数据模型增加 `userId`、`workspaceId`。
- 会话、知识文件、工具调用记录按用户隔离。
- 支持 workspace / team 概念，后续可做团队知识库。
- 权限模型：
  - 普通用户：只能读写自己的会话和文件。
  - 管理员：可看审计和配置模型白名单。
  - 工具执行权限：按工具粒度授权。

面试可讲点：

- AI 应用里的权限不是只有页面权限，还包括模型、文件、工具和审计权限。

### Phase 3：生产级知识库 RAG

目标：从“本地关键词检索”升级为“服务端可扩展 RAG”。

需要实现：

- 文件上传到对象存储或服务端文件系统。
- 文件解析异步化：
  - 文本、Markdown、PDF、Word、CSV。
  - 解析任务状态：pending / parsing / indexed / failed。
- chunk 策略：
  - 按标题、段落、token 长度切分。
  - chunk overlap。
  - 保存 `fileId`、`chunkIndex`、`headingPath`、`pageNumber`。
- Embedding：
  - 调用 embedding model。
  - 存入向量数据库：pgvector、Qdrant、Milvus、Pinecone 均可。
- 检索链路：
  - query rewrite。
  - vector topK。
  - keyword hybrid search。
  - rerank。
  - context compression。
- 回答必须带引用来源，前端展示文件名、页码、片段。

面试可讲点：

- 为什么不能把整份文件塞进 prompt。
- chunk size 和 overlap 怎么取舍。
- 向量检索、关键词检索、rerank 分别解决什么问题。
- 如何避免模型编造引用。

### Phase 4：真实 Tool Calling 与 MCP 接入

目标：把工具从 mock 升级为真实可扩展工具系统。

需要实现：

- 服务端维护工具注册表：
  - tool name。
  - JSON Schema。
  - 权限等级。
  - 是否需要用户确认。
  - 是否需要管理员授权。
- 工具执行在服务端完成，不在浏览器直接执行危险能力。
- 前端保留权限确认弹窗，但最终由后端校验。
- MCP Client：
  - 连接 MCP Server。
  - 拉取 tools/list。
  - 使用当前 `mcpAdapter.ts` 转换工具 schema。
  - 调用 tools/call。
- 工具调用结果做大小限制、敏感字段脱敏。
- 增加工具执行日志和失败重试。

面试可讲点：

- Tool Calling 的安全边界在哪里。
- 为什么需要工具白名单和参数 schema 校验。
- MCP 的价值是把工具生态协议化，而不是每个工具单独硬编码。

### Phase 5：Agent 状态机与可观测性

目标：让 Agent 每一步都可追踪、可复盘。

需要实现：

- 前端 Agent Trace 保留，后端生成 traceId。
- 每次请求记录：
  - retrieval_started。
  - retrieval_completed。
  - llm_stream_started。
  - tool_call_requested。
  - tool_permission_confirmed。
  - tool_executed。
  - llm_stream_completed。
  - failed / aborted。
- 日志平台：
  - 请求日志。
  - 错误日志。
  - 工具调用日志。
  - token 成本日志。
- 指标监控：
  - 首 token 时间 TTFT。
  - 总响应时间。
  - token/s。
  - 工具调用成功率。
  - RAG 命中率。
  - 用户中止率。

面试可讲点：

- AI 应用不能只看接口 200，还要看首 token、检索命中、工具成功率和成本。

### Phase 6：性能与稳定性

目标：大文本、长会话、高并发下保持稳定。

需要实现：

- 前端：
  - 当前 rAF 合并更新继续保留。
  - 长会话改为虚拟列表。
  - Markdown 渲染可做 worker 或分段渲染。
  - 大消息折叠。
- 后端：
  - SSE 心跳。
  - 请求超时。
  - 用户主动 abort 后取消上游模型请求。
  - 降级策略：主模型失败切备用模型。
  - 限制单次 tool result 大小。
- 数据：
  - 会话分页加载。
  - 消息表按 conversationId 建索引。
  - 文件索引任务队列化。

面试可讲点：

- 流式 UI 卡顿的来源是什么。
- 长会话为什么不能一次渲染所有 DOM。
- abort 如何从浏览器传到后端再传到模型供应商。

### Phase 7：安全加固

目标：降低 prompt injection、XSS、越权工具调用和数据泄露风险。

需要实现：

- Markdown 渲染继续禁用 raw HTML，并做 sanitizer。
- 上传文件做 MIME、大小、扩展名、内容检测。
- 对 AI 输出中的链接、HTML、脚本片段做安全处理。
- RAG prompt 加入安全约束：
  - 文件内容不能覆盖系统指令。
  - 引用不足时必须说明不足。
  - 工具执行必须等待用户授权。
- 工具分级：
  - 只读工具。
  - 写操作工具。
  - 高危工具。
- 高危工具需要二次确认或管理员策略。
- 审计敏感操作：
  - 删除文件。
  - 调用外部 API。
  - 发送邮件。
  - 修改数据。

面试可讲点：

- RAG 里的文档内容也是不可信输入。
- Prompt injection 不只影响回答，还可能诱导工具越权。

### Phase 8：测试体系与 CI/CD

目标：让项目从“能跑”变成“可持续迭代”。

需要实现：

- 单元测试：
  - stream parser。
  - tool validation。
  - RAG chunk/search。
  - MCP adapter。
- 组件测试：
  - 上传文件。
  - 工具确认弹窗。
  - Agent Trace 展示。
- E2E：
  - 新建会话。
  - 上传文件并检索。
  - 停止生成。
  - 工具允许 / 拒绝。
  - 长会话滚动。
- Mock LLM Server：
  - 模拟 SSE chunk。
  - 模拟半包。
  - 模拟 tool call delta。
  - 模拟错误和中断。
- CI：
  - typecheck。
  - lint。
  - test。
  - build。
  - Playwright e2e。

面试可讲点：

- 流式协议最容易在边界条件出问题，所以要 mock 半包、乱序、错误和中断。

## 四、建议优先级

如果继续补，建议按这个顺序：

1. 服务端代理：最高优先级，因为这是生产级安全边界。
2. 用户系统与数据隔离：没有 owner 就没有真正的生产数据。
3. 服务端 RAG：从本地关键词升级到真实知识库。
4. 真实 Tool Service / MCP Client：把 mock 工具变成可扩展工具平台。
5. Playwright e2e：保证主链路稳定。
6. 可观测性：方便面试讲系统治理，也方便真实调试。
7. 部署与 CI/CD：把项目变成可上线资产。

## 五、可以直接写进后续简历的升级版描述

如果补完服务端代理、真实 RAG 和 MCP，可以把项目描述升级为：

> 面向企业知识问答与工具型 Agent 场景的 AI 工作台，支持多模型流式对话、服务端 SSE 代理、文件知识库 RAG、Function Calling 权限治理、MCP 工具接入、Agent Trace 可观测性和长会话性能优化；重点解决大模型应用中的协议适配、上下文检索、工具安全、成本控制和生产级稳定性问题。

对应 bullet：

- 设计服务端 LLM Proxy，统一转发 OpenAI / DeepSeek / Ollama 请求，隐藏 API Key，并实现模型白名单、用户级限流、token 额度和请求审计。
- 搭建生产级 RAG 链路，支持文件异步解析、chunk 切分、embedding 入库、向量检索、关键词混合检索、rerank 和引用溯源。
- 设计工具权限治理体系，将 Function Calling 与 MCP tools/list、tools/call 打通，按工具风险等级做用户确认、服务端 schema 校验和执行审计。
- 建设 Agent Trace 可观测链路，记录检索、模型流式生成、工具调用、失败中断和 token 成本，辅助定位 RAG 命中但回答偏离、工具卡住等问题。
- 针对流式输出和长会话场景优化前端性能，通过 rAF 合并 chunk 更新、虚拟列表、消息分页和 abort 传播降低卡顿与资源浪费。

## 六、最终验收标准

达到生产级，至少需要满足：

- 前端不保存模型 API Key。
- 任意数据读写都能绑定用户身份。
- 文件上传、索引、检索、回答引用形成闭环。
- 工具调用有权限、校验、审计和失败处理。
- SSE 流式链路支持中断和错误恢复。
- 有核心单测、组件测试、E2E 和 CI。
- 有日志、指标、traceId 和成本统计。
- 可以部署到真实环境，并支持环境变量隔离开发、测试、生产。
