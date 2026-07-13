# 后续商业化升级

旧版“后期升级计划”中的 P0/P1/P2 已在 `production` 分支完成，不再把已实现功能列成未来事项。

下一阶段只保留真实外部基础设施工作：

1. PostgreSQL 保存用户、membership、知识元数据与审计。
2. 对象存储 + 队列 + 文档解析服务处理原文件。
3. 真实 embedding、向量数据库与 rerank。
4. Redis 承担多副本限流、额度与 capability 防重放。
5. OIDC/SSO、KMS、OpenTelemetry、集中日志与告警。
6. Kubernetes/托管容器的灰度、自动扩缩和灾备。

实现现状与替换边界见 [PRODUCTION_ARCHITECTURE.md](PRODUCTION_ARCHITECTURE.md)，部署顺序见 [DEPLOYMENT.md](DEPLOYMENT.md)。
