# AI Chat 项目简历写法

## 项目名称

AI Agent Workbench

## 技术栈

React 19、TypeScript、Zustand、Fastify、Zod、SSE/ReadableStream、IndexedDB、JWT HttpOnly Cookie、Playwright、Docker、GitHub Actions

## 一句话描述

面向 AI 研发与诊断场景的 Agent 工作台，支持多协议流式对话、workspace 知识检索、受控 Tool Calling 和监控分析；重点解决模型密钥边界、流式协议容错、权限与防重放、可观测性及生产交付问题。

## 推荐 bullet

- 设计 Fastify SSE Gateway，将 provider 密钥、Base URL、模型白名单、分钟限流、日 token 额度、超时与脱敏审计收口到服务端；浏览器默认只发送严格校验的业务 payload，并支持 Abort 向上游传播。
- 抽象统一 LLM Adapter，兼容 OpenAI Responses、Chat Completions、DeepSeek SSE 与 Ollama JSONL；基于 buffer 处理半包/粘包与 tool-call delta 聚合，并用 `requestAnimationFrame` 合并流式 UI 更新。
- 实现 workspace 隔离的 RAG 闭环：文件类型/字节/配额校验、202 异步索引、文本切片、关键词与本地向量混合召回、来源注入及 owner/admin 删除权限。
- 为 Tool Calling 设计“参数 Schema 校验 + 用户确认 + 服务端复验 + 60 秒一次性 capability”机制，capability 绑定 user/workspace/tool/args hash/jti，阻断参数篡改、越权与重放。
- 使用 Zustand selector 控制订阅粒度，通过 persist v2 迁移清除历史浏览器密钥；会话使用 IndexedDB，身份使用 HttpOnly Cookie，明确区分本地 Demo 与生产信任边界。
- 建立 12 个前端/SDK 核心测试、18 个服务端集成/安全测试，以及桌面和移动端 Playwright 流程；GitHub Actions 覆盖 lint、类型、测试、构建、生产依赖审计、E2E 与容器构建。

## 面试展开

### 一面

- 用半包测试解释为什么不能 `JSON.parse(chunk)`。
- 用 settingStore 解释 selector、不可变更新、persist migration 和 `getState()`。
- 用 ChatPage 解释 ref、effect 清理、AbortController 和递归工具轮次。

### 二面

- 画出 user -> RAG -> LLM -> tool -> confirm -> capability -> execute -> LLM。
- 解释严格 Schema、allowlist 与 Prompt injection 的关系。
- 说明当前 hash embedding 的目的和真实 embedding/rerank 的替换方式。
- 解释 rAF 合并更新的收益和丢帧/最终 flush 处理。

### 三面

- 解释 Cookie、RBAC、workspace、审计、额度和成本边界。
- 主动说明 JSON/JSONL 只适合单实例，商业化如何接 DB/Redis/Object/Vector。
- 说明 SLO、告警、灰度、回滚和密钥轮换，而不是只讲功能。

## 可写与不可写

可以写：

- “实现了 30 个自动化测试”，因为仓库可运行证明。
- “SDK ESM 构建约 30.19 KB”，但应注明是当前未 gzip 构建输出。
- “覆盖桌面和移动端 E2E”，因为 Playwright 配置可验证。

不要直接写：

- “支持百万并发”“99.99% 可用性”。
- “完整向量数据库/Rerank”，当前只是可替换的本地混合检索。
- “已经商业部署”，除非你真的部署、压测并有数据。
- “性能提升 70%”，除非保存基线、脚本、环境和复测结果。

## 30 秒介绍

> 这个项目从纯前端 AI Demo 演进成了一个单节点生产参考。我保留了前端对 SSE/JSONL 半包、Tool Calling 和高频渲染的处理，同时增加 Fastify 安全边界，把密钥、模型白名单、限流、额度和审计放到服务端。RAG 按 workspace 隔离，工具执行必须经过用户确认和一次性 capability。项目还和独立 Monitor SDK 联动，并用 30 个核心/服务端测试及 Playwright 验证关键链路。对于商业部署，我也明确了 DB、Redis、对象存储、向量库和 SSO 的替换点。
