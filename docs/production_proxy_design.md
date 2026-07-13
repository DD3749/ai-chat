# SSE Gateway 专项设计

## 为什么必须有服务端

浏览器环境无法保守 provider 密钥。把 Key 放在源码、localStorage 或 `VITE_*` 中，本质上都会交付给用户。浏览器也不能决定任意 Base URL、模型、额度或高权限工具。

因此 production 分支默认请求 `POST /api/ai/chat`：

1. HttpOnly Cookie 恢复 user、workspace 和 role。
2. 严格 Schema 拒绝 `apiKey`、`baseUrl` 等额外字段。
3. 服务端检查 provider/model allowlist、消息数、Prompt 预算、分钟限流和每日额度。
4. 从服务端环境读取 endpoint 与 Key。
5. 将 provider 的 SSE/JSONL 原样流回浏览器，浏览器复用统一 parser。
6. 用户 Abort 时向上游传播取消。
7. 写入脱敏审计和低基数指标。

## 为什么不在服务端拼成完整 JSON 再返回

完整缓冲会失去首 token 体验，增加内存和尾延迟。Gateway 使用 Web Stream 转发 chunk，前端再按协议事件解析。反向代理必须关闭响应缓冲并允许长连接，否则应用代码虽然流式，用户仍会一次性收到。

## Tool Calling

Gateway 只向模型暴露服务端注册的 Tool Schema。模型返回 tool intent 后：

```text
model intent -> frontend validation -> user confirmation
             -> server authorization -> one-time capability
             -> server execution -> tool result -> next model round
```

弹窗不是唯一安全边界。服务端会重新校验角色、参数和 capability scope，拒绝篡改、过期与重放。

## 可验证点

- Network payload 中没有 API Key 或 Base URL。
- 非 allowlist model 返回 400。
- 过快请求返回 429。
- Prompt 超预算被拒绝。
- 浏览器中止后上游 fetch 收到 AbortSignal。
- 审计预览已经脱敏。
- 生产环境缺少关键 secret 时进程启动失败。

这些行为由 `server/tests/app.test.ts` 和 `server/tests/security.test.ts` 覆盖。
