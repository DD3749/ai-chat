# AI Chat Production Reference

这是一个可运行、可测试、可部署的 AI Agent 工作台与浏览器监控 SDK 联动项目。重点不是堆聊天功能，而是把 AI 应用最容易被追问的工程边界真正落到代码中：服务端密钥、流式协议、RAG 隔离、工具授权、监控上报、审计、限流、测试和部署。

## 分支定位

| 分支 / 标签 | 用途 | 是否继续改动 |
| --- | --- | --- |
| `main` / `v1.0.0-demo` | 冻结的本地 Demo 基线 | 不覆盖 |
| `study/demo-mastery` | 从前端基础开始学习 Demo | 只做学习笔记和练习 |
| `production` | 面试生产级参考实现 | 当前分支 |

建议先完全掌握 `study/demo-mastery`，再对照 `production` 学习系统如何跨过浏览器信任边界。

## 系统能力

### AI Chat

- React 19、TypeScript、Zustand 精准订阅、IndexedDB 会话持久化。
- 统一适配 OpenAI Responses、Chat Completions、DeepSeek SSE 与 Ollama JSONL。
- 浏览器只请求 `/api/ai/chat`，厂商密钥和 Base URL 只存在服务端。
- 模型白名单、消息数量、Prompt 预算、每分钟请求数、每日额度与上游超时。
- 服务端 RAG：文件校验、异步索引、workspace 隔离、关键词与本地向量混合检索。
- Tool Calling：参数校验、用户确认、60 秒签名 capability、参数绑定、一次性执行与审计。
- HttpOnly 会话、角色权限、CORS、Helmet、请求 ID、审计日志和 Prometheus 指标。

### Sky Monitor SDK

- 独立 npm workspace 包，构建 ESM、CommonJS 和类型声明。
- 插件化采集 Error、HTTP、Performance、Route、rrweb Replay 与 AI 流式指标。
- TTFT、TTLB、Stall、chunk、字节数、完成/失败/中止状态。
- 批量上报、指数退避、在线重试、IndexedDB 离线队列和页面退出 Beacon 兜底。
- Report Server 负责去重、脱敏、workspace 隔离和指标聚合。
- AI Chat 可经受控工具读取监控摘要，形成“采集 -> 授权 -> AI 辅助诊断”闭环。

## 架构

```mermaid
flowchart LR
  Browser["React + Zustand<br/>SSE UI / Permission UI"] -->|"HttpOnly session"| API["Fastify API"]
  SDK["Sky Monitor SDK<br/>Error / SSE / rrweb"] -->|Batch report| API
  API --> Policy["Auth / RBAC / Quota<br/>Audit / Tool capability"]
  Policy --> LLM["OpenAI / DeepSeek / Ollama"]
  Policy --> RAG["Knowledge Store<br/>Hybrid retrieval"]
  Policy --> Monitor["Monitor Store<br/>Metrics / diagnosis"]
```

完整设计见 [生产架构](docs/PRODUCTION_ARCHITECTURE.md)。

## 本地生产链路演示

要求 Node.js 24+。该命令使用 Mock LLM，不需要模型密钥，并固定在独立端口，不影响 `5173` 的原 Demo。

```bash
git switch production
npm ci
npm run demo:production
```

- Web: <http://127.0.0.1:5174/>
- API readiness: <http://127.0.0.1:8788/health/ready>

默认连接模式是 `production-proxy`。输入“调用时间工具”可以演示工具确认和一次性服务端授权；上传文本文件后可演示异步索引与检索。

## 接入真实模型

复制 `.env.example` 为 `.env`，配置服务端变量：

```dotenv
OPENAI_API_KEY=your-server-side-key
OPENAI_MODELS=gpt-5.6
OPENAI_API_MODE=responses
MOCK_LLM=false
```

停止正在运行的 Mock 演示，然后运行 `npm run demo:openai`。前端登录后会从 `/api/ai/catalog` 同步服务端 provider、模型白名单与 API 模式；只有白名单包含多个模型时才需要在下拉框中选择。不要把密钥写入 `VITE_*` 变量；Vite 会把这类变量暴露给浏览器。

## 生产启动

```bash
npm run hash-password -- "replace-with-a-strong-password"
docker compose --env-file .env.production up --build -d
```

生产配置会 fail closed：禁止默认 Demo 鉴权，要求独立的会话/capability 密钥、本地管理员密码哈希和 Metrics Token。完整步骤见 [部署手册](docs/DEPLOYMENT.md)。

## 验证

```bash
npm run lint
npm run typecheck
npm test
npm run benchmark
npm run test:e2e
npm run build
npm audit --omit=dev --audit-level=high
```

当前自动化覆盖：

- 13 个前端与 SDK 核心逻辑测试。
- 19 个服务端集成与安全测试。
- 6 个桌面与移动端 E2E 场景：流式响应、模型目录、长会话窗口、RAG、一次性工具授权、移动抽屉。
- GitHub Actions：lint、类型、测试、基准正确性、构建、安全审计、Playwright 和 Docker 构建。

固定输入的测试环境、数据和可写入简历的结论见 [基准测试报告](docs/BENCHMARKS.md)。耗时数据只作为本机快照，CI 断言聚焦解析正确性、批量边界和 DOM 窗口，避免把机器波动当作回归。

## 关键代码

| 主题 | 入口 |
| --- | --- |
| 聊天与工具状态机 | `src/pages/ChatPage.tsx` |
| 多协议流式适配 | `src/services/llmClient.ts`、`src/services/streamParser.ts` |
| Zustand 配置与迁移 | `src/stores/settingStore.ts` |
| API 组装与安全中间件 | `server/app.ts`、`server/plugins/auth.ts` |
| SSE Gateway | `server/routes/ai.ts` |
| RAG | `server/routes/knowledge.ts`、`server/lib/knowledgeStore.ts` |
| Tool capability | `server/routes/tools.ts`、`server/tools.ts` |
| Report Server | `server/routes/monitor.ts`、`server/lib/monitorEventStore.ts` |
| Monitor SDK | `packages/sky-monitor-sdk/src` |
| E2E | `e2e/production-flow.spec.ts` |
| 基准测试 | `benchmarks/run.ts`、`docs/BENCHMARKS.md` |

## 工程边界

这个分支是“面试生产级参考实现”，不是宣称已经运营的商业 SaaS。当前 JSON/JSONL 存储适合单实例演示和代码审查；多实例生产应替换为 PostgreSQL、对象存储、向量数据库、Redis、集中日志与正式 OIDC/SSO。替换点和迁移顺序已在架构、部署文档中明确。

## 学习文档

- [文档索引](docs/README.md)
- [生产架构与设计取舍](docs/PRODUCTION_ARCHITECTURE.md)
- [部署、回滚与运维](docs/DEPLOYMENT.md)
- [基准测试与可复现结果](docs/BENCHMARKS.md)
- [从 Demo 到三轮技术面的掌握顺序](docs/INTERVIEW_MASTERY.md)
- [AI Chat 简历写法](docs/resume_ai_chat.md)
- [Monitor SDK 简历写法](docs/resume_monitor_sdk_linkage.md)
