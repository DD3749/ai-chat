# 从 Demo 到三轮技术面的完全掌握路线

## 1. 学习原则

不要从 production 分支开始背架构。你的正确顺序是：

1. 在 `study/demo-mastery` 掌握浏览器端完整主流程。
2. 能独立解释和手写核心逻辑后，再切到 `production`。
3. 每学一个生产模块，都回答“Demo 有什么风险、代码如何解决、商业系统还差什么”。
4. 简历只写能从代码、测试或测量结果证明的内容。

掌握的标准不是“看懂”，而是满足四件事：能画图、能顺着调用栈讲、能改一个需求、能定位一个故障。

## 2. 第一阶段：Demo 基础

分支：`study/demo-mastery`

### 第 1 步：React 与路由骨架

阅读：

1. `src/main.tsx`
2. `src/App.tsx`
3. `src/components/Sidebar.tsx`
4. `src/pages/ChatPage.tsx`
5. `src/pages/SettingsPage.tsx`

你必须讲清：

- 组件为什么重新渲染。
- state、ref 和 effect 的区别。
- StrictMode 为什么可能让开发期副作用执行两次。
- 路由参数如何决定当前 conversation。
- AbortController 为什么放 ref，不放普通变量。

练习：给聊天页增加一个只影响输入区的字符计数，观察哪些组件重渲染。

### 第 2 步：Zustand

阅读：

- `src/stores/chatStore.ts`
- `src/stores/settingStore.ts`
- `src/stores/knowledgeStore.ts`

必须掌握四条：

1. 组件用 selector 精准订阅，例如 `useStore(s => s.provider)`。
2. 对象和数组不可变更新，例如 `{ ...state.models, [provider]: model }`。
3. 异步 action 可直接写 `async`，在 await 前后明确 loading/error。
4. 非组件 service 用 `useStore.getState()` 获取调用时最新状态。

练习：为设置增加一个字段，完成默认值、setter、persist、版本迁移和组件订阅。

### 第 3 步：IndexedDB 与多标签同步

阅读：

- `src/services/db.ts`
- `src/services/knowledgeDb.ts`
- chat store 中的 BroadcastChannel。

必须讲清：

- localStorage 同步阻塞、容量小，为什么不适合聊天记录。
- IndexedDB 事务和对象存储的基本模型。
- 多标签写入可能出现的顺序、一致性和冲突问题。
- persist 中什么能存、什么不该存。

练习：删除一个会话后刷新页面并打开第二个标签，验证状态一致。

### 第 4 步：流式协议

阅读：

- `src/services/llmClient.ts`
- `src/services/streamParser.ts`
- `tests/core.test.ts`

必须能手写：

```ts
buffer += decoder.decode(chunk, { stream: true });
const lines = buffer.split('\n');
buffer = lines.pop() ?? '';
for (const line of lines) {
  // 只解析完整协议行
}
```

必须讲清：

- TCP/ReadableStream chunk 为什么会半包或粘包。
- SSE 的 `data:`、空行和 `[DONE]`。
- Ollama JSONL 与 SSE 的差异。
- tool call 参数为何可能分多个 delta 到达。
- Abort、网络错误和 provider 错误如何区分。

练习：给 parser 写“一个 JSON 被切成三段”和“两个事件在一个 chunk”测试。

### 第 5 步：Tool Calling 与 RAG

阅读：

- `src/services/toolsRegistry.ts`
- `src/services/toolValidation.ts`
- `src/services/knowledgeBase.ts`
- `ChatPage.tsx` 中的 `generateReply`

必须画出：

```text
user -> retrieve -> model -> tool intent -> validate -> confirm
     -> execute -> tool result -> model -> final answer
```

必须讲清：

- 模型输出为什么是不可信输入。
- 工具白名单、Schema、确认和最大轮数分别解决什么风险。
- chunk、召回、上下文预算和引用来源是什么。
- 关键词检索是最小闭环，不等于完整商业 RAG。

练习：新增一个纯函数工具，补参数错误、用户拒绝和成功三个测试场景。

## 3. 第二阶段：Production 分支

### 第 6 步：跨过浏览器信任边界

对照阅读：

- 前端：`src/services/llmClient.ts`、`src/services/apiClient.ts`
- 后端：`server/routes/ai.ts`、`server/config.ts`
- 鉴权：`server/plugins/auth.ts`

按一次请求逐行追踪：

1. 页面组织 messages。
2. service 用 `getState()` 读取 provider/model。
3. 浏览器只发受限 payload。
4. Cookie 恢复 principal。
5. Zod 拒绝额外字段。
6. allowlist、频率、日额度和 token 预算检查。
7. 服务端拼 provider 请求并转发流。
8. abort 传播，审计落盘，指标更新。

你要能回答：

- API Key 放 localStorage 的攻击面是什么。
- 为什么前端不能传任意 Base URL。
- SSE 经过 Nginx 为什么可能“假流式”。
- 多实例下进程内限流为什么失效，如何迁 Redis。

### 第 7 步：服务端 RAG 与工具 capability

阅读：

- `server/lib/knowledgeStore.ts`
- `server/routes/knowledge.ts`
- `server/routes/tools.ts`
- `server/tools.ts`

必须理解：

- owner 和 workspace 是两个维度。
- 文件名 basename、扩展名、声明大小和真实字节数都要校验。
- 202 processing 为什么优于同步阻塞上传请求。
- capability 为什么绑定 args hash、jti、user、workspace 和过期时间。
- 用户确认只是交互授权，服务端仍必须重新鉴权。
- jti 存内存只适合单节点，多实例要用 Redis `SET NX + TTL`。

练习：修改工具参数后重放 capability，确认服务端返回 403；重复使用原 capability，确认返回 409。

### 第 8 步：Monitor SDK 与 Report Server

阅读：

- `packages/sky-monitor-sdk/src/core.ts`
- `packages/sky-monitor-sdk/src/plugins.ts`
- `packages/sky-monitor-sdk/src/transport.ts`
- `packages/sky-monitor-sdk/src/aiStreamMetrics.ts`
- `server/routes/monitor.ts`

必须讲清：

- SDK 核心为何不依赖 React。
- plugin setup/dispose 如何避免重复监听和内存泄漏。
- TTFT、TTLB、Stall 与普通 duration 的区别。
- sendBeacon、fetch keepalive 和 IndexedDB 各自负责哪一段兜底。
- rrweb 隐私、采样、分段、动态加载和数据量控制。
- event id 去重为什么必须服务端也做。

练习：断网发送监控事件，再恢复网络，观察离线队列重传；同一个 event id 上报两次，验证服务端只保留一次。

### 第 9 步：交付能力

阅读：

- `Dockerfile`
- `compose.yaml`
- `.github/workflows/ci.yml`
- `playwright.config.ts`
- `e2e/production-flow.spec.ts`

必须讲清：

- multi-stage Docker build、非 root 用户和 healthcheck。
- liveness 与 readiness 的区别。
- 为什么锁文件安装用 `npm ci`。
- 单测、集成测试、E2E 分别防什么。
- 为什么 E2E 使用 Mock LLM，但仍能验证完整应用协议。
- 灰度、监控、回滚和数据兼容如何配合。

## 4. 三轮技术面表达

### 一面：基本功

目标：证明不是只会调用 AI API。

重点准备：

- React 渲染、effect 清理、闭包、ref。
- Zustand selector、不可变更新、异步 action、persist migration。
- TypeScript 联合类型、unknown、类型收窄、Zod 运行时校验。
- fetch、ReadableStream、TextDecoder、AbortController。
- IndexedDB、HTTP Cookie、CORS、XSS/CSRF 基础。

推荐讲法：先从一个真实 bug 或测试入手，再解释原理。例如网络 chunk 半包会导致 `JSON.parse(chunk)` 随机失败，所以项目用 buffer + 完整行解析，并有切片测试。

### 二面：方案与权衡

目标：证明能把复杂链路拆开。

重点准备：

- 多协议 Adapter 为什么放 service，不放页面。
- Agent tool loop 的状态机与终止条件。
- RAG 异步索引、混合检索、引用和删除一致性。
- capability 与普通“弹窗确认”的安全差异。
- SDK 插件生命周期、离线队列和幂等。
- 流式渲染 rAF 合并、懒加载 rrweb、长会话 DOM 控制。

每个问题按“问题 -> 约束 -> 方案 -> 代价 -> 下一步”回答。

### 三面：生产与业务

目标：证明知道系统为什么能上线、哪里还不能。

重点准备：

- 信任边界、身份、workspace、RBAC 和审计。
- 限流、额度、超时、成本与降级。
- JSON 文件单节点的限制以及 DB/Redis/Object/Vector 迁移。
- Metrics、SLO、告警、灰度、回滚、密钥轮换。
- AI 输出不可信，Prompt injection 不能绕过独立权限系统。
- 哪些能力已经由代码证明，哪些属于商业部署路线。

不要承诺“绝对不会泄漏”“支持无限并发”或“完整生产 SaaS”。成熟的回答会主动说明边界。

## 5. 面试前验收清单

你应当不看文档完成：

- 10 分钟画完整架构图。
- 15 分钟讲一遍流式请求调用栈。
- 15 分钟讲一遍工具 capability 威胁模型。
- 10 分钟讲 RAG 从上传到引用。
- 10 分钟讲 SDK 从 capture 到离线重传。
- 手写半包 parser、Zustand store 和简单 rate limiter。
- 给一个失败 E2E，通过浏览器 Network、request id、服务端日志定位。
- 解释当前 30 个测试和 4 类 E2E 分别保护什么。
- 说出至少三个“当前没做，但商业化必须做”的能力。

连续两次在 90 分钟内完成，才算真正掌握，不是背熟。

## 6. 可验证的简历表述

AI Chat：

> 构建 React + TypeScript AI Agent 工作台，设计 Fastify SSE Gateway 将模型密钥、模型白名单、限流、额度和审计收口到服务端；统一适配 Responses/Chat Completions/Ollama 流，并通过 buffer 与 rAF 分别解决协议半包和高频渲染问题。

RAG 与工具：

> 实现 workspace 隔离的异步知识索引与混合检索；为 Tool Calling 设计“前端确认 + 服务端参数复验 + 60 秒一次性 capability”闭环，防止参数篡改、越权和重放。

Monitor SDK：

> 将浏览器监控抽成独立 ESM/CJS TypeScript 包，采集错误、HTTP、rrweb 与 AI TTFT/TTLB/Stall，使用批处理、指数退避、IndexedDB 和 Beacon 构建弱网上报链路，并与 Chat 工具权限系统联动辅助诊断。

质量：

> 建立 30 个核心/服务端自动化测试及桌面、移动端 Playwright 流程，CI 覆盖类型、lint、构建、安全审计、E2E 与 Docker 构建。

只有在你能现场打开对应代码、解释测试和复现流程后，才把这些 bullet 放进简历。

## 7. 建议训练节奏

| 周次 | 内容 | 交付物 |
| --- | --- | --- |
| 第 1 周 | React、TypeScript、Zustand | 手画组件/store 数据流 |
| 第 2 周 | IndexedDB、SSE、Abort | 手写 parser + 测试 |
| 第 3 周 | Tool loop、RAG | 状态机图 + 新工具 |
| 第 4 周 | Gateway、Auth、Quota | 一次请求调用栈 |
| 第 5 周 | Capability、SDK、Report | 威胁模型 + 弱网实验 |
| 第 6 周 | Docker、CI、E2E、模拟面试 | 90 分钟完整项目陈述 |

每天最后用自己的话写“今天解决了什么风险，付出了什么代价”。这会直接变成面试时最有说服力的表达。
