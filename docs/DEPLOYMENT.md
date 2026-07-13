# 部署、运维与回滚手册

## 1. 选择运行方式

| 场景 | 命令 | 模型 | 数据 |
| --- | --- | --- | --- |
| 学习原 Demo | 在 `study/demo-mastery` 运行 `npm run dev` | 浏览器直连/本地 | 浏览器 |
| 生产链路本地演示 | `npm run demo:production` | Mock LLM | `data/` |
| 本地真实 OpenAI 演示 | `npm run demo:openai` | 服务端 OpenAI provider | `data/` |
| 单节点部署 | Docker Compose | 服务端 provider | volume |
| 商业多节点 | 容器平台 + 托管基础设施 | 服务端 provider | DB/Redis/Object/Vector |

生产链路演示会使用 `5174/8788`，不会覆盖原 Demo 的 `5173`。

## 2. 环境要求

- Node.js 24+，npm 使用仓库中的 `package-lock.json`。
- Docker 部署需要可用的 Docker Engine。
- 正式公网部署必须有 TLS 终止层。
- Ollama 在容器外运行时，默认通过 `host.docker.internal:11434` 访问。

## 3. 本地 Mock 演示

```bash
npm ci
npm run demo:production
```

打开 <http://127.0.0.1:5174/>。该模式仍走 Fastify 身份、Gateway、RAG、工具 capability 和 Report Server，仅把上游模型换成确定性 Mock，便于离线演示与 E2E。

停止时在运行终端按 `Ctrl+C`。

## 4. 本地真实模型

复制开发环境模板：

```powershell
Copy-Item .env.example .env
```

选择至少一个 provider：

```dotenv
MOCK_LLM=false
OPENAI_API_KEY=replace-me
OPENAI_MODELS=gpt-5.6
OPENAI_API_MODE=responses
```

运行：

```bash
npm run demo:openai
```

登录后前端会通过 `/api/ai/catalog` 自动同步服务端默认 provider、模型白名单和 OpenAI API 模式。模型配置变化时自动迁移到新的服务端默认值；同一配置版本内保留用户在白名单中的选择。`demo:openai` 与 Mock 演示使用相同端口，切换前应先停止当前进程。

浏览器请求中不应出现 provider API Key 或任意 Base URL。可在开发者工具 Network 中验证 `/api/ai/chat` payload。

## 5. 生成生产密钥

先生成管理员密码哈希：

```bash
npm run hash-password -- "use-a-long-unique-password"
```

生成随机会话密钥和 Metrics Token。PowerShell 示例：

```powershell
[Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).ToLower()
```

执行三次，分别填入：

- `SESSION_SECRET`：至少 32 字符。
- `METRICS_TOKEN`：至少 24 字符。
- `TOOL_CAPABILITY_SECRET`：至少 32 字符，不能与会话密钥相同。

不要提交 `.env.production`，仓库只提交 `.env.production.example`。

## 6. 单节点 Docker Compose

```powershell
Copy-Item .env.production.example .env.production
```

至少修改：

```dotenv
SESSION_SECRET=...
BOOTSTRAP_ADMIN_EMAIL=...
BOOTSTRAP_ADMIN_PASSWORD_HASH=...
METRICS_TOKEN=...
TOOL_CAPABILITY_SECRET=...
CORS_ORIGINS=https://chat.example.com
OPENAI_API_KEY=...
```

构建并启动：

```bash
docker compose --env-file .env.production up --build -d
docker compose ps
```

验证：

```bash
curl http://127.0.0.1:8787/health/live
curl http://127.0.0.1:8787/health/ready
curl -H "Authorization: Bearer YOUR_METRICS_TOKEN" http://127.0.0.1:8787/metrics
```

容器以非 root 的 `node` 用户运行，前端静态产物和 API 同源，由 Fastify 提供。持久数据位于 `ai_chat_data` volume。

## 7. 反向代理要求

公网入口建议只暴露 443，并代理到容器 8787：

- 强制 HTTP 跳转 HTTPS。
- 保留长连接与流式响应，不缓存 `text/event-stream`。
- 关闭代理层响应缓冲，避免 SSE 变成批量返回。
- 设置比 `UPSTREAM_TIMEOUT_MS` 略长的读超时。
- 透传 `X-Request-Id`，并只在可信代理后启用 `TRUST_PROXY=true`。
- 为 Cookie 增加 Secure；跨站部署时重新评估 SameSite 和 CSRF 策略。

前端与 API 同源最简单，可减少 CORS 和 Cookie 风险。

## 8. 健康、指标与告警

探针：

- liveness: `GET /health/live`
- readiness: `GET /health/ready`

Prometheus：

- endpoint: `GET /metrics`
- auth: `Authorization: Bearer <METRICS_TOKEN>`

首批告警建议：

| 告警 | 条件示例 |
| --- | --- |
| API 错误率 | 5xx 比例 5 分钟 > 2% |
| Provider 超时 | 10 分钟持续增长 |
| AI TTFT | P95 超过产品基线 |
| Stream Stall | 每会话 Stall 显著升高 |
| RAG 索引失败 | 失败任务 > 0 持续 10 分钟 |
| Monitor 队列 | 客户端重试/丢弃持续增长 |
| 磁盘 | volume 使用率 > 75% |

先采集一周真实基线，再确定阈值，不要把本地数字包装成线上 SLO。

## 9. 数据备份

单节点需备份 volume 中：

- `audit.jsonl`
- `monitor-events.jsonl`
- `knowledge.json`

备份必须：

1. 加密。
2. 限制访问。
3. 有保留期和删除策略。
4. 定期执行恢复演练。

JSONL 是演示适配器，不适合长期高并发。正式数据进入 PostgreSQL/日志平台后，使用快照、PITR 和跨区域策略。

## 10. 发布与回滚

发布前：

```bash
npm ci
npm run lint
npm run typecheck
npm test
npm run test:e2e
npm run build
npm audit --omit=dev --audit-level=high
```

推荐镜像以 Git commit SHA 标记，不使用可变 `latest` 作为唯一回滚依据。

灰度顺序：

1. 新版本读取旧数据，先跑迁移兼容检查。
2. 部署一个 canary 实例。
3. 验证 health、登录、SSE、RAG、工具和 Report Server。
4. 观察错误率、TTFT、内存和磁盘。
5. 扩大流量。

回滚：

1. 将流量切回上一 SHA 镜像。
2. 不直接删除新版本写入的数据。
3. 若包含数据迁移，使用向后兼容 Schema 或事先准备的 down/forward fix。
4. 保留故障 request id、审计和监控快照用于复盘。

## 11. 密钥轮换

- Provider Key：服务端 secret manager 更新，滚动重启，不经过前端。
- Session Secret：正式系统应支持当前/上一密钥短期并存，否则轮换会让全部会话失效。
- Tool Capability Secret：独立轮换；等待最长 60 秒 capability 过期后撤销旧密钥。
- Metrics Token：监控系统与服务端采用双 Token 过渡。
- 管理员密码：替换 bcrypt 哈希并撤销旧会话。

仓库泄漏密钥时不能只删除 Git 文件，必须立即吊销并重发。

## 12. 多节点商业化迁移

单节点上线前必须完成：

1. 用户、membership、知识元数据和审计进入 PostgreSQL。
2. 文件进入对象存储，解析进入异步队列。
3. embedding 进入向量库，检索服务支持版本和引用。
4. rate limit、quota、capability jti 进入 Redis。
5. 接入 OIDC/SSO、KMS/Secret Manager、OpenTelemetry 和集中日志。
6. 对上传、Prompt、模型输出和工具执行建立数据分级与保留政策。

这些属于外部基础设施接入，不应在简历里写成当前仓库已经部署完成。
