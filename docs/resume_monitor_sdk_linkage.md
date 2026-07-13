# Sky Monitor SDK 简历写法

## 项目名称

Sky Monitor SDK

## 技术栈

TypeScript、tsup、PerformanceObserver、Fetch/XHR、History API、rrweb、IndexedDB、sendBeacon、ReadableStream、Fastify

## 一句话描述

面向 AI 流式应用的插件化浏览器监控 SDK，采集传统前端错误/性能/路由/Replay 与 TTFT、TTLB、Stall 等 AI 指标，通过可靠上报链路进入 Report Server，并经受控 Tool Calling 为 AI Chat 提供诊断摘要。

## 推荐 bullet

- 设计无框架依赖的插件化 SDK，统一 setup/dispose/capture 生命周期，按 Error、Performance、HTTP、Route、rrweb 和 AI Stream 拆分能力；使用 tsup 输出 ESM、CommonJS、source map 与类型声明。
- 针对 AI 流式响应建立 response time、TTFT、TTLB、chunk、bytes、Stall、completed/failed/aborted 指标，区分首 token 慢、中途卡顿和用户主动中止。
- 实现批量传输、指数退避、online retry、IndexedDB 离线队列及页面退出 Beacon fallback；Report Server 通过 event id 去重、递归脱敏和 workspace 绑定保证幂等与数据边界。
- 动态加载 rrweb，默认 mask 输入并禁用 canvas、字体和内联图片采集，通过分段与采样控制隐私、体积和主包成本。
- 与 AI Chat 的权限系统联动，将 `get_monitor_snapshot` 设为 admin 服务端工具；每次读取都经过用户确认、短期一次性 capability 和审计，避免模型直接读取监控数据。
- 为 SDK、流式指标、脱敏、Report API 和工具重放补充自动化测试，并在根项目 Playwright 中覆盖真实浏览器联动。

## 一面讲法

- plugin interface 如何做到框架无关。
- listener、observer、history patch 如何在 dispose 中恢复。
- sendBeacon、fetch keepalive 与普通 fetch 的区别。
- IndexedDB 为什么适合离线队列。
- TypeScript 公共类型和构建产物如何设计。

## 二面讲法

- TTFT、TTLB、Stall 分别对应哪类体验与故障。
- 网络 chunk、SSE event 和 UI render 不是同一层。
- 指数退避为什么要有上限和抖动。
- 客户端重试为什么仍需服务端 event id 幂等。
- rrweb 的 mask、采样、分段、权限和保留期。

## 三面讲法

- Collector 如何无状态扩容，事件如何进入消息队列。
- Metrics 为什么不能把 userId/traceId 当 label。
- Replay 与普通日志在存储、权限和合规上的差异。
- 多租户配额、采样下发、告警路由和数据删除。
- AI 只能读取聚合或授权范围，不能绕过监控平台权限。

## 可验证数字

- 当前 SDK ESM 产物约 30.19 KB，CJS 约 35.19 KB，来自 `npm run build:sdk`。
- rrweb 被拆为动态 chunk，当前应用生产构建中约 178.58 KB、gzip 约 55.42 KB。

构建数字会随依赖和配置变化。投递简历前重新构建，并只写你当时的真实输出。

## 商业边界

当前 Report Store 是单节点 JSONL 实现。Kafka、ClickHouse、对象存储、集中 Replay 服务、租户采样平台和告警中心属于明确的后续架构，不是仓库已完成能力。
