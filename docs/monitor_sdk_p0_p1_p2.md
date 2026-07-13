# Sky Monitor SDK P0 / P1 / P2 实现说明

这份文档说明 `sky-monitor-sdk` 如何与当前 `ai-chat` 联动。定位上，`ai-chat` 是 AI Agent 工作台，`sky-monitor-sdk` 是监控采集底座；两者组合后形成“采集 -> 诊断 -> AI 分析 -> 工具化排查”的闭环。

## P0：插件化 SDK 与 AI Chat 联动

已实现内容：

- SDK 核心：`src/monitor-sdk/core.ts`
  - `SkyMonitorSDK.init()`
  - 插件注册与卸载
  - 统一 `capture()` 事件入口
  - 事件内存环形缓存
  - `getSnapshot()` 供 UI 和工具读取
- 插件体系：`src/monitor-sdk/plugins.ts`
  - `SessionPlugin`：记录会话启动。
  - `ErrorPlugin`：采集 `window.onerror` 和 `unhandledrejection`。
  - `PerformancePlugin`：采集 navigation、paint 等性能指标。
  - `RoutePlugin`：劫持 History API，记录 SPA 路由变化。
  - `ReplayPlugin`：轻量采样 click/input/scroll 和 DOM mutation。
- AI Chat 联动：
  - `src/App.tsx` 初始化 SDK。
  - `src/stores/monitorStore.ts` 将 SDK 事件同步到 Zustand。
  - `src/pages/ChatPage.tsx` 右侧新增 Sky Monitor SDK 面板。

面试可讲：

- SDK 不绑定 React，核心是 TypeScript 插件化架构。
- React 项目只是 SDK 的一个宿主，通过 store 做 UI 展示。
- 插件按需挂载，天然支持 tree-shaking 和后续 npm 发布。

## P1：AI 流式链路指标与离线上报

已实现内容：

- AI 流式指标：`src/monitor-sdk/aiStreamMetrics.ts`
  - TTFT：首 token 时间。
  - TTLB：流式完成时间。
  - chunk 数量、字节数、字符数。
  - Stall：相邻 chunk 间隔超过阈值的卡顿次数。
  - 最大 chunk 间隔。
  - completed / failed / aborted 状态。
- LLM 接入：`src/services/llmClient.ts`
  - Ollama JSONL 流。
  - OpenAI / DeepSeek Chat Completions SSE。
  - OpenAI Responses API SSE。
  - 每条流式请求都会生成 traceId，并在开始、完成、失败、中止时上报事件。
- 上报队列：`src/monitor-sdk/transport.ts`
  - 优先 `navigator.sendBeacon`。
  - fallback 到 `fetch keepalive`。
  - 失败时进入内存队列。
  - 浏览器环境支持 IndexedDB 持久化队列。

面试可讲：

- 传统 HTTP 监控只能看接口耗时，AI 流式场景必须拆成 TTFT、Stall、TTLB。
- 首 token 慢通常和模型排队、prompt 过长、网络握手有关。
- 中途 Stall 可能是模型推理卡顿、网络代理缓冲或客户端解析阻塞。
- 用户 abort 后要区分“主动中止”和“真实失败”。

## P2：Replay 采样、AI 工具分析与简历联动

已实现内容：

- Replay 轻量采样：
  - 不依赖 rrweb，也能先记录交互和 DOM mutation 的事件矩阵。
  - 后续可以替换为 rrweb 完整录制。
- 监控分析工具：
  - `src/services/toolsRegistry.ts` 新增 `get_monitor_snapshot`。
  - 模型可以通过 Tool Calling 读取 SDK 采集到的错误、SSE 指标、Replay 采样。
  - 仍然走现有工具权限确认弹窗，不绕过用户授权。
- 分析摘要：
  - `src/monitor-sdk/analytics.ts` 计算错误数、AI 流式链路数、平均 TTFT、平均 TTLB、Stall 次数、风险等级。

面试可讲：

- Monitor SDK 不是孤立项目，它为 AI Chat 提供可观测数据源。
- AI Chat 通过工具调用读取监控快照，具备“让模型辅助排障”的闭环雏形。
- Replay 采样解决“用户说卡了但复现不了”的问题。

## 与简历图片项目的对应关系

图片中的 `sky-monitor-sdk` 强调：

- 插件化架构。
- SSE 流式指标体系。
- sendBeacon + fetch fallback。
- IndexedDB 离线队列。
- rrweb 会话录制。
- 与 Sky-Chat 本地联调。

当前项目已落地对应能力：

- 插件化：`SessionPlugin / ErrorPlugin / PerformancePlugin / RoutePlugin / ReplayPlugin`。
- SSE 指标：TTFT / TTLB / Stall / chunk count。
- 上报：sendBeacon / fetch fallback / IndexedDB queue。
- Replay：轻量事件矩阵，后续可替换 rrweb。
- 联调：`ai-chat` 页面展示监控面板，模型可通过 `get_monitor_snapshot` 工具读取监控数据。

## 后续生产级升级

如果继续补生产级，可以按这个顺序：

1. 独立 package：拆出 `packages/sky-monitor-sdk`，使用 tsup 输出 ESM/CJS/UMD。
2. rrweb 插件：接入真实 rrweb，只在错误前后窗口采样，控制体积和隐私风险。
3. HTTP 插件：fetch/XHR monkey patch，采集请求耗时、状态码、错误分类。
4. Report Server：实现 `/api/monitor/report`，接收 SDK 上报。
5. Dashboard：监控看板展示错误、性能、AI 流式指标、Replay 入口。
6. AI 诊断：把监控事件作为 RAG/工具上下文，让 AI 自动输出排障报告。
