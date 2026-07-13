# Sky Monitor SDK P0 / P1 / P2

## P0：独立 SDK 与基础采集

已实现：

- 源码独立在 `packages/sky-monitor-sdk`，宿主按包名引用。
- tsup 输出 ESM、CommonJS、source map 和 `.d.ts`。
- `SkyMonitorSDK` 管理 init、插件 setup/dispose、capture 和最近事件快照。
- 插件采集 Error、Unhandled Rejection、Fetch/XHR、Performance 和 SPA Route。
- SDK 不依赖 React，React 只通过 Zustand 把快照展示到 UI。

验收：

```bash
npm run build:sdk
```

当前 ESM 核心构建约 30.19 KB，数值应以实际构建输出为准。

## P1：AI 流式指标与可靠上报

已实现：

- `startAIStreamTrace` 在统一 LLM 层采集 response time、TTFT、TTLB、Stall、chunk、bytes 和 completed/failed/aborted。
- transport 按批发送，失败使用指数退避。
- 离线事件进入 IndexedDB，网络恢复时重传。
- 页面隐藏/退出时优先 Beacon，普通路径使用 Fetch。
- Report API 对 event id 去重并递归脱敏。
- workspace 范围内聚合错误和 AI 流式摘要。

关键代码：

- `packages/sky-monitor-sdk/src/aiStreamMetrics.ts`
- `packages/sky-monitor-sdk/src/transport.ts`
- `server/routes/monitor.ts`
- `server/lib/monitorEventStore.ts`

## P2：rrweb、权限联动与交付

已实现：

- rrweb 通过动态 import 加载，不进入应用同步启动路径。
- 默认遮蔽输入，不录制 canvas、字体和内联图片，并分段控制会话体积。
- `get_monitor_snapshot` 是服务端工具，只允许 admin。
- 每次工具执行都需要前端确认和 60 秒一次性 capability。
- AI Chat 可以读取 workspace 监控摘要辅助诊断，但模型不能直接访问 Report Store。
- Playwright 覆盖确认弹窗和工具执行；CI 构建 SDK、应用和容器。

## 生产边界

当前 JSONL Report Store 是单节点参考。商业部署需要：

1. SDK 数据分级、采样配置、用户删除和保留期。
2. Report Collector 无状态化，事件进入 Kafka/Pulsar。
3. ClickHouse/时序数据库存指标，Object Storage 存 Replay。
4. Redis/数据库保证全局幂等。
5. Replay 查看需要独立权限、审计和短期签名地址。
6. 告警路由、SLO、租户配额和成本治理。

不要在简历中把这些外部系统写成当前仓库已经实现。
