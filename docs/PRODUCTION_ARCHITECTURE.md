# AI Chat + Sky Monitor SDK 生产架构

## 1. 这份实现的边界

本分支把 Demo 中最关键的生产风险落实成可运行代码，目标是能回答三类问题：

1. 浏览器为什么不能持有模型密钥，服务端代理如何保持流式体验。
2. RAG 和 Tool Calling 如何做身份、workspace、参数和审计隔离。
3. AI 流式链路如何监控、重试、回放并被 Agent 安全读取。

它是单节点生产参考实现。真正商业部署仍需接入托管数据库、对象存储、向量数据库、Redis、OIDC、密钥管理、日志平台和多副本编排。

## 2. 总体结构

```mermaid
flowchart TB
  subgraph Browser
    UI["React UI"]
    State["Zustand + IndexedDB"]
    MonitorSDK["Sky Monitor SDK"]
  end

  subgraph Fastify
    Auth["Session / RBAC"]
    Gateway["AI SSE Gateway"]
    ToolPolicy["Tool Capability Policy"]
    KnowledgeAPI["Knowledge API"]
    ReportAPI["Monitor Report API"]
    Ops["Audit / Metrics / Health"]
  end

  UI --> Auth
  UI --> Gateway
  UI --> ToolPolicy
  UI --> KnowledgeAPI
  MonitorSDK --> ReportAPI
  Gateway --> Providers["OpenAI / DeepSeek / Ollama"]
  KnowledgeAPI --> KnowledgeStore["Knowledge Adapter"]
  ReportAPI --> MonitorStore["Monitor Adapter"]
  ToolPolicy --> MonitorStore
  Auth --> Ops
```

浏览器负责交互、增量渲染和明确的用户确认；服务端负责所有不可交给浏览器信任的决策。

## 3. P0：安全网关与流式主链路

### 3.1 请求边界

`POST /api/ai/chat` 只接受严格 Zod Schema：

- provider、model、apiMode、messages 和服务端已知 tools。
- 拒绝额外字段，因此客户端传入 `apiKey` 或 `baseUrl` 会直接失败。
- provider Base URL 和 API Key 只从服务端环境变量读取。
- model 必须命中对应 provider allowlist。
- 限制消息数、估算 Prompt token、单用户分钟窗口和 UTC 日额度。

代码入口：`server/routes/ai.ts`、`server/config.ts`。

### 3.2 流式传输

```mermaid
sequenceDiagram
  participant U as Browser
  participant G as Fastify Gateway
  participant L as LLM Provider
  U->>G: POST /api/ai/chat + HttpOnly session
  G->>G: auth / schema / allowlist / quota
  G->>L: server-side credential + AbortSignal
  L-->>G: SSE or JSONL chunks
  G-->>U: raw streamed chunks
  U->>U: buffer complete lines + normalize events
  U->>U: rAF batched render
  U-xG: abort on user stop/navigation
  G-xL: propagate abort
```

网络 chunk 不等于协议事件。前端 `streamParser.ts` 保留半包 buffer，只消费完整行，再统一文本增量和 tool call delta。OpenAI 官方也建议按语义事件处理 Responses 流，而不是假设每个网络块都是完整消息：[Streaming API responses](https://developers.openai.com/api/docs/guides/streaming-responses)。

### 3.3 身份与安全默认值

- 会话 JWT 存在 `HttpOnly`、`SameSite=Lax` Cookie，不放 localStorage。
- 本地账号密码只保存 bcrypt 哈希。
- 所有业务资源从已验证 principal 获取 `userId/workspaceId/role`，不信任请求体里的身份。
- Helmet、CORS allowlist、Fastify rate limit、body limit 和请求 ID 默认启用。
- 生产环境禁止 Demo Auth，缺少会话密钥、独立 capability 密钥、密码哈希或 Metrics Token 时启动失败。
- 审计日志会脱敏 API Key、Bearer/JWT、邮箱和手机号，不保存完整 Prompt。

### 3.4 前端双模式

- `production-proxy` 是默认模式，前端请求同源 API，不持久化密钥。
- `local-direct` 只用于学习本地 Ollama或比较旧 Demo。
- Zustand persist v2 迁移会主动清空旧 API Key，并强制回到代理模式。
- 组件使用 selector 精准订阅；数组和对象用不可变更新；服务层通过 `useStore.getState()` 读取即时配置。

## 4. P1：RAG、工具治理与真实 SDK

### 4.1 RAG 数据流

```mermaid
sequenceDiagram
  participant U as User
  participant K as Knowledge API
  participant S as Knowledge Store
  U->>K: upload name/type/size/text
  K->>K: extension/path/byte/quota checks
  K-->>U: 202 processing
  K->>S: async chunk + index
  U->>K: search(query)
  K->>S: workspace-scoped hybrid retrieval
  S-->>U: top hits + source metadata
```

当前索引采用关键词分数与确定性本地 hash embedding 的余弦分数混合，目的是让检索、隔离、异步状态和引用闭环可离线测试。它不是宣称达到商业 embedding 质量。

商业替换时保持路由契约不变：

1. 原文件进入 S3/OSS，并进行 MIME 检测、病毒扫描和内容安全检查。
2. 队列任务解析 PDF/Office，按语义切片。
3. 使用真实 embedding，写入 pgvector/Milvus/Elasticsearch。
4. keyword + vector 召回后 rerank，保留 document/chunk/version 引用。
5. 删除文件时异步清理对象、向量和缓存。

### 4.2 Tool Calling 安全闭环

模型输出始终视为不可信输入。当前闭环：

1. 模型仅能看到服务端注册的严格工具 Schema。
2. 前端弹窗展示工具名与参数，用户明确允许。
3. `/api/tools/authorize` 再次校验身份、角色、工具名和参数。
4. 服务端签发 60 秒 capability，绑定 user、workspace、tool、args hash 和 jti。
5. `/api/tools/execute` 验签、重验参数并检查 jti 未使用。
6. capability 使用一次后立即失效；执行和拒绝都进入审计。

`get_monitor_snapshot` 只允许 admin。参数变化、用户变化、workspace 变化、过期或重放都会失败。严格工具定义与服务端校验也符合 OpenAI 对函数调用 Schema 和执行闭环的建议：[Function calling](https://developers.openai.com/api/docs/guides/function-calling)。

### 4.3 Monitor SDK 包

`packages/sky-monitor-sdk` 是独立 workspace，不依赖 React：

- `core.ts`：SDK 生命周期、插件注册、统一 capture。
- `plugins.ts`：Error、Performance、Fetch/XHR、Route 和动态加载 rrweb。
- `aiStreamMetrics.ts`：TTFT、TTLB、Stall、chunk、bytes 和状态。
- `transport.ts`：batch、指数退避、IndexedDB、online retry、Beacon fallback。
- `analytics.ts`：面向诊断的摘要。

rrweb 使用动态 import，默认遮蔽输入，不录制 canvas、字体和内联图片，并按段控制数据量。应用主包不会同步加载 rrweb。

### 4.4 Report Server

`POST /api/monitor/report` 接收 SDK 批次：

- 递归脱敏字段和 URL。
- 用 event id 去重。
- 绑定当前 workspace。
- 单节点写入 JSONL，内存维护最近窗口和摘要。
- 暴露错误数、TTFT、TTLB、Stall 等聚合，不把 userId/traceId 放进指标 label，避免高基数。

## 5. P2：权限、可观测性与交付

### 5.1 RBAC

当前角色：

| 权限 | member | admin |
| --- | --- | --- |
| AI 对话 | 是 | 是 |
| 查看知识库 | 是 | 是 |
| 删除自己的文件 | 是 | 是 |
| 清空 workspace 知识库 | 否 | 是 |
| 读取监控摘要工具 | 否 | 是 |
| 查看审计记录 | 否 | 是 |

商业系统应把硬编码角色替换为 OIDC/企业 SSO + 数据库 membership，并把权限判定保持在服务端。

### 5.2 可观测性

- `/health/live`：进程存活。
- `/health/ready`：配置和服务可接流量。
- `/metrics`：Bearer Token 保护的 Prometheus 文本。
- 每个请求都有 trace/request id。
- AI 审计记录 provider/model、估算 token、状态码、耗时和结果，不记录原始密钥。
- SIGTERM/SIGINT 停止接流量并优雅关闭。

推荐生产 SLO：

| 指标 | 示例目标 |
| --- | --- |
| API 可用性 | 99.9% |
| Gateway 非模型开销 P95 | < 150 ms |
| 工具授权错误率 | < 0.5% |
| Monitor 上报接收率 | > 99% |
| RAG 索引任务成功率 | > 99% |

SLO 是部署后的目标，不是当前本地运行数据。

### 5.3 测试金字塔

- 核心单测：流式半包、tool delta、参数校验、检索、监控指标和脱敏。
- 服务端集成：鉴权、模型白名单、限流、RAG 隔离、capability 重放、Metrics Token 和 fail-closed 配置。
- Playwright：桌面/移动端真实浏览器走 Gateway、RAG、确认弹窗和工具执行。
- CI：锁文件安装、lint、类型、测试、构建、生产依赖安全审计、E2E 和容器构建。

## 6. 数据一致性与扩容路线

当前文件适配器刻意保持接口边界，单机便于阅读：

| 当前 | 商业生产替换 | 原因 |
| --- | --- | --- |
| JSON/JSONL Knowledge、Audit、Monitor | PostgreSQL + 对象存储 + 向量库 | 事务、查询、备份、并发 |
| 进程内 rate limit / quota | Redis 原子计数 | 多副本一致 |
| 进程内 capability jti | Redis SET NX + TTL | 跨副本防重放 |
| 本地 bootstrap user | OIDC / SSO | 生命周期、MFA、企业治理 |
| 本地日志 | OpenTelemetry + 日志平台 | 跨服务追踪和告警 |

迁移原则是先替换 Adapter，不改浏览器契约；然后做双写、校验、灰度读取，最后切流并保留回滚窗口。

## 7. 关键故障与降级

- Provider 超时：Abort 上游，返回结构化错误，记录审计；不无限重试生成请求。
- 浏览器断开：Gateway 传播 abort，避免继续计费。
- Monitor 上报失败：SDK 入 IndexedDB，网络恢复后指数退避重传。
- RAG 索引失败：文件状态标记 failed，不把半索引内容用于检索。
- capability 过期或重放：拒绝执行，用户重新确认。
- 磁盘写失败：生产应让 readiness 失败并告警；当前适配器错误会进入服务端日志。

## 8. 安全检查清单

- 密钥仅通过服务端 secret 注入，遵循最小权限并定期轮换。
- 生产域名使用 TLS，Cookie 开启 Secure。
- CORS 只列真实前端域名，反向代理正确配置 trusted proxy。
- 上传文件做真实 MIME、病毒、压缩炸弹和内容扫描。
- Prompt injection 不能只靠提示词；工具权限、数据权限和参数校验必须独立成立。
- 审计日志限制访问、加密保存并设置保留期。
- 依赖安全审计进入 CI，发现 high/critical 阻断发布。

OpenAI 的生产建议同样强调密钥安全、请求限制、用量监控和按环境隔离：[Production best practices](https://developers.openai.com/api/docs/guides/production-best-practices)。
