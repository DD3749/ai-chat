# Sky Monitor SDK：前端与大模型监控深度融合指南

> 当前仓库已完成 P0 / P1 / P2 原型实现：代码位于 `src/monitor-sdk`，并已接入 `ai-chat` 右侧监控面板和 `get_monitor_snapshot` 工具。详细实现说明见 `docs/monitor_sdk_p0_p1_p2.md`，简历写法见 `docs/resume_monitor_sdk_linkage.md`。

## 1. 产品定位与核心价值
跳出传统的 CRUD 页面开发，打造一款无侵入式的底座监控 SDK。
不仅用于监控常规的前端 JS 异常与网络性能，针对现代 AI 时代的痛点，独创**大模型流式响应（SSE）专项监控体系**。最终能够通过 npm 发布，并且直接串联到我们的 Agent 项目中，实现“监控 -> 截获 -> AI 解析 -> 自动定损”的**研发自治闭环**。

---

## 2. 核心技术栈设计
*   **研发基石**：原生 `TypeScript`（坚决零侵入，不耦合 React/Vue 框架）
*   **构建基石**：`tsup`（输出通用的 `ESM / CJS / UMD` 模块格式，具备极佳的开发体验）
*   **性能基石**：`PerformanceObserver` 与 `web-vitals`
*   **通信与存储基石**：`navigator.sendBeacon` 与 `IndexedDB`（支持静默上报与离线弱网重传）
*   **复盘引擎**：`rrweb`（DOM 突变无头记录）

---

## 3. 标准化架构：插件化按需挂载
SDK 核心框架极为精简，调度各个独立的插件（Plugin），支持开发者用 Tree-Shaking 自由选用组装：

```ts
import SkyMonitor from '@yourname/sky-monitor-sdk';
import { ErrorPlugin, SSEPerfPlugin, RrwebPlugin } from '@yourname/sky-monitor-sdk/plugins';

SkyMonitor.init({
  dsn: 'https://your-report-server.com/api',
  plugins: [
    new ErrorPlugin(),         // 捕获 JS 运行时报错、Promise 未捕获异常
    new SSEPerfPlugin(),       // [独创核心] 监控大模型首字出现时间、卡顿与中断
    new RrwebPlugin({          // 静默录制报错前 30 秒的用户屏幕操作
      recordConsole: true
    }) 
  ]
});
```

---

## 4. 八步破冰执行路线图（未来的开发剧本）

*   **Step 1（建地基）**：搭建 `tsup` + `TypeScript` 裸环境，完成核心的发布订阅机制（Event Bus），设计 SDK 的初始化（Init）挂载流程。
*   **Step 2（攻克异常）**：开发 `ErrorPlugin`。从魔改重写 `window.onerror` 到劫持 `unhandledrejection` 开始，学习如何抓取深层堆栈（Error.stack）。
*   **Step 3（攻克网络）**：开发 `HttpPlugin`。探究如何 Monkey-patch（猴子补丁机制）去重写浏览器的原生 XMLHttpRequest 和 Fetch。
*   **Step 4（攻克性能）**：引入性能指标，手写 `PerformanceObserver` 拿取 FP, LCP, CLS 核心数据。
*   **Step 5（独创战役：SSE 劫持）**：**【面试最硬核】** 我们将专门针对 `ReadableStream` 进行二次代理劫持，计算 AI 流式返回数据的第一滴水（TTFB）、断流卡顿（Stall）与完成时段（TTLB）。
*   **Step 6（数据突围）**：处理 SDK 卸载与突发死机的上报。编写 `sendBeacon` 和基于 `IndexedDB` 的持久化故障重传队列。
*   **Step 7（时光倒流）**：对接强悍的 `rrweb` 引擎，实现最小侵入的页面操作录制矩阵。
*   **Step 8（巅峰合体）**：打包推送到 `npm`，然后在现有的 `ai-chat` 项目中通过修改我们刚才做过的 Tools 调用，让大模型直接拥有获取此 SDK 监控数据的能力！

---

> _随时可以通过输入：“开始干 SDK 第一步”，来唤出我进入开发模式。_
