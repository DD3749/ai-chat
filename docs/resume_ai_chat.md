# AI Chat 项目简历写法

## 推荐项目名

AI Agent Chat Workbench

## 技术栈

React 19、TypeScript、Zustand、IndexedDB、React Markdown、Vite、OpenAI Responses API、Chat Completions、Ollama、SSE、Tool Calling、MCP Adapter

## 项目描述

面向大模型应用研发场景的前端 Agent 工作台，支持多模型流式对话、文件上传与本地知识库检索、工具调用权限确认、Agent Trace 状态追踪、会话持久化和多标签同步；重点解决 AI 应用中的流式协议解析、RAG 上下文注入、Function Calling 闭环、前端状态一致性和高频渲染性能问题。

## 简历 bullet

- 设计统一 LLM 适配层，兼容 Ollama JSONL、OpenAI/DeepSeek Chat Completions SSE 和 OpenAI Responses API，将多协议事件解析收敛为统一 `ChatResult`，降低页面层复杂度。
- 实现 Function Calling 多轮闭环：解析模型工具调用、校验工具白名单与 JSON 参数、弹窗确认工具权限、执行本地工具并将 `role=tool` 结果回填上下文，限制最大工具轮数避免递归失控。
- 搭建浏览器本地 RAG 最小闭环：支持文本文件上传、IndexedDB 持久化、chunk 切片、关键词检索和引用片段注入 system context，避免将整库直接塞入 prompt。
- 构建 Agent Trace 面板，记录检索命中、模型流式生成、工具授权、工具执行、失败/中止等状态，提升 AI 工作流的可观测性和问题定位效率。
- 优化流式渲染性能：使用 `requestAnimationFrame` 合并高频 chunk 更新，长会话仅渲染最近消息窗口，减少频繁 `setState` 和 DOM 节点带来的卡顿。
- 加固 Markdown 与工具边界：默认不启用 raw HTML，限制可渲染标签；工具调用参数按 schema 校验，用户确认后才执行，降低 prompt injection 与越权工具调用风险。
- 抽象 MCP tool schema 适配器，将 MCP 工具描述转换为 Function Calling 工具定义，并构造 `tools/call` JSON-RPC 请求，为后续接入外部工具生态预留扩展点。
- 使用 Zustand selector 精准订阅页面状态，聊天记录落 IndexedDB，配置项落 localStorage，并通过 BroadcastChannel 实现多标签会话同步。

## 面试展开顺序

1. 先讲多协议流式解析：为什么不能直接 `JSON.parse(chunk)`，如何处理半包、`[DONE]`、tool call delta 聚合。
2. 再讲 Tool Calling：模型输出不可信，所以需要工具注册表、参数校验、用户授权、最大轮数和工具结果回填。
3. 然后讲 RAG：上传文件不是亮点，亮点是切片、检索、引用注入和不上传整库的上下文预算意识。
4. 接着讲性能：stream chunk 高频触发时用 rAF 合并更新，长会话用渲染窗口控制 DOM 压力。
5. 最后讲工程边界：生产环境 API Key 不能放前端，需要服务端代理、鉴权、限流、审计和模型白名单。

## 三轮面试可防守问题

- 一面：React 状态管理、Zustand selector、不可变更新、IndexedDB、SSE 解析、AbortController。
- 二面：Tool Calling 状态机、RAG 上下文注入、流式渲染性能、Markdown 安全、并发与多标签同步。
- 三面：为什么做 LLM 适配层、为什么预留 MCP、生产代理如何设计、权限边界和成本控制如何落地。
