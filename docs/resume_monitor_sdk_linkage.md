# Sky Monitor SDK 简历写法与三轮面试展开

## 项目名

Sky Monitor SDK

## 技术栈

TypeScript、IndexedDB、sendBeacon、Fetch keepalive、PerformanceObserver、History API、MutationObserver、SSE、ReadableStream、Zustand、AI Tool Calling

## 项目描述

面向 AI 流式对话场景设计的前端监控 SDK，支持插件化采集错误、性能、路由、Replay 交互采样和大模型 SSE 流式链路指标；与 AI Chat Agent 工作台联动后，模型可通过工具调用读取监控快照，辅助分析首 token 慢、流式卡顿、请求失败和用户操作复现问题。

## 简历 bullet

- 设计插件化 SDK 架构，将采集能力拆分为 `SessionPlugin`、`ErrorPlugin`、`PerformancePlugin`、`RoutePlugin`、`ReplayPlugin`，通过统一 `capture()` 事件入口收敛数据，降低宿主框架耦合。
- 针对 AI 流式响应扩展指标体系，在 LLM 请求层采集 TTFT、TTLB、chunk 数量、字节数、Stall 次数、最大 chunk 间隔和 abort/error 状态，补齐传统 HTTP 监控无法解释流式卡顿的问题。
- 实现弱网上报链路，优先使用 `sendBeacon`，失败后 fallback 到 `fetch keepalive`，并通过 IndexedDB 持久化离线队列，降低页面关闭或网络波动导致的数据丢失。
- 基于 History API 监听 SPA 路由变化，结合 MutationObserver 和交互事件采样构建轻量 Replay 事件矩阵，为后续接入 rrweb 完整会话回放预留接口。
- 与 AI Chat 项目联动，在聊天工作台展示监控面板，并通过 `get_monitor_snapshot` Tool Calling 暴露错误、性能、SSE 链路和 Replay 采样数据，让模型参与诊断分析。
- 为监控事件构建摘要分析层，计算错误数、平均 TTFT、平均 TTLB、Stall 次数和风险等级，支持面向研发排障的可观测性闭环。

## 和 AI Chat 如何一起讲

不要把两个项目讲成两个孤立 Demo。推荐表达：

> AI Chat 是智能分析台，Monitor SDK 是数据采集底座。AI Chat 负责对话、RAG、Tool Calling 和 Agent Trace；Monitor SDK 负责采集错误、性能、SSE 流式指标和 Replay 采样。两者联动后，可以让模型通过工具读取监控快照，输出诊断建议，形成“监控采集 -> AI 分析 -> 工具化排查”的闭环。

## 一面展开

重点讲基础实现：

- TypeScript 插件接口如何设计。
- Zustand selector 如何让监控面板精准订阅。
- `PerformanceObserver` 能采集哪些指标。
- History API 如何监听 SPA 路由。
- IndexedDB 为什么适合存离线队列。
- `sendBeacon` 和普通 fetch 的差异。

## 二面展开

重点讲工程难点：

- 为什么 AI 流式场景不能只看接口总耗时。
- TTFT、TTLB、Stall 分别代表什么。
- ReadableStream chunk 为什么可能半包。
- 如何区分用户 abort、网络失败、模型返回异常。
- 如何控制 Replay 数据量和隐私风险。
- SDK 如何避免强耦合 React/Vue。

## 三面展开

重点讲架构价值：

- AI 冲击下，前端不只是写 UI，还要建设 AI 应用的可观测性底座。
- 监控数据可以成为 Agent 的工具输入，让模型从“回答问题”升级为“辅助排障”。
- 生产级需要服务端 Report API、用户隔离、采样策略、隐私脱敏、成本控制和告警治理。
- 与 AI Chat 联动后，项目具备平台化潜力：聊天只是入口，监控、知识库、工具和 Trace 才是系统护城河。

## 面试高频追问答案

### 为什么不用普通 HTTP 监控？

普通 HTTP 监控只能看到请求开始和结束。AI 流式响应里，用户体验主要取决于首 token 时间和中途是否卡顿，所以必须单独采集 TTFT、Stall、TTLB。

### sendBeacon 有什么价值？

`sendBeacon` 适合页面卸载时静默上报，不阻塞跳转；但它不保证一定成功，所以要有 `fetch keepalive` 和 IndexedDB 离线队列兜底。

### Replay 会不会侵犯隐私？

生产级必须做采样、脱敏和权限控制。输入框内容、敏感 DOM、token、手机号等字段要过滤；高风险页面默认禁用录制。

### 怎么和 AI Chat 形成闭环？

Monitor SDK 把错误、性能、SSE 指标、Replay 采样收集起来；AI Chat 通过 `get_monitor_snapshot` 工具读取监控快照，模型再结合项目知识库和 Agent Trace 输出诊断结论。
