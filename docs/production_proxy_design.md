# 生产代理与安全设计

这个项目的前端可以直连 OpenAI、DeepSeek 或本地 Ollama，适合学习和本地演示。生产环境不建议把第三方 API Key 放在浏览器端，应该增加一层服务端代理。

## 目标

- 浏览器只携带用户登录态，不暴露模型厂商 API Key。
- 服务端统一做鉴权、限流、审计、模型白名单和成本控制。
- 保持 SSE 流式转发能力，前端仍然按 chunk 增量渲染。
- Tool Calling 必须经过权限确认，危险工具需要服务端二次校验。

## 请求链路

1. 前端把 `messages`、`tools`、`provider`、`model` 发送到 `/api/ai/chat`。
2. 服务端读取用户身份，校验会话权限、模型白名单和每日额度。
3. 服务端从安全存储读取厂商 API Key，拼装真实请求。
4. 服务端以流式方式转发模型返回的 SSE，不缓存完整敏感内容。
5. 前端解析 SSE，使用 `requestAnimationFrame` 合并 UI 更新，结束后持久化最终消息。

## 服务端必须做的校验

- `model` 只能来自配置白名单。
- `baseUrl` 不允许由前端任意传入，避免 SSRF。
- `messages` 做长度限制，单次请求限制 token 预算。
- `tools` 只能使用服务端注册表中的工具定义。
- 工具参数使用 JSON Schema 校验，且工具执行结果按大小截断。
- 对文件上传做大小、类型和内容扫描限制。

## 前端已经具备的配合点

- 设置页支持 provider/model/baseUrl/API mode 切换，后续可以把 baseUrl 指向自建代理。
- `llmClient` 已把 Chat Completions、Responses API、Ollama 封装成统一 `chat()` 接口。
- 工具调用前有用户权限确认弹窗。
- 本地知识库只把命中的文本片段注入 system context，不上传整库。
- 流式输出已经用 rAF 合并，降低高频 setState 压力。

## 可扩展接口示例

```http
POST /api/ai/chat
Content-Type: application/json

{
  "provider": "openai",
  "model": "gpt-4o-mini",
  "apiMode": "responses",
  "messages": [],
  "tools": []
}
```

服务端返回仍然使用 `text/event-stream`，前端可以复用当前解析器。
