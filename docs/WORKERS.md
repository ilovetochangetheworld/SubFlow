# Cloudflare Workers 可行性验证

**未适配、未部署。** 目前可运行的服务入口是 Node.js 或 Docker。2026-12-14 的本地 Miniflare 检查使用 Miniflare 5.20261208.1 / workerd 1.20261208.1，兼容日期 2026-07-01 + nodejs_compat，仅用合成数据，无云端凭据与上游请求。

| 已验证或核对的差异 | 对 SubFlow 的影响 |
|---|---|
| workerd 中可以导入 `node:sqlite`，但测试中的 `DatabaseSync` 不能构造。Cloudflare 将该模块标为 [stub](https://developers.cloudflare.com/workers/configuration/compatibility-flags/#enable-nodesqlite-module)。 | 当前 Node/SQLite 数据层与进程内调度不能原样部署，不能用兼容标志宣称已支持。 |
| 本地测试中 SQLite Durable Object 的 4 MiB BLOB 和 D1 的 32 字节 BLOB 在运行时完整重启后均可读；同版本并发只接受一个写入，并拒绝已过时的版本。 | SQLite Durable Object 的 [生产 SQL 单行/BLOB 限制为 8 MB](https://developers.cloudflare.com/durable-objects/platform/limits/#sql-storage-limits)，其保存模型可以再验证。D1 [生产上限为 2,000,000 字节](https://developers.cloudflare.com/d1/platform/limits/)，不能直接保存 4 MiB 密文工作区；本地超限能写不代表生产可用。 |
| Node 实现会校验解析出的地址，再固定连接目标，并保留原域名作 TLS 认证。Workers 的 [resolveOverride](https://developers.cloudflare.com/workers/runtime-apis/request/#the-cf-property-requestinitcfproperties) 不是任意上游的等价机制，受同一 zone 约束。 | 未来 Worker 版应先禁用远程拉取，除非具有专门的受限出站服务或等价且独立验证过的网络约束。定时任务亦需独立设计和验证，不能照搬 Node 进程内计时器。 |

可继续验证的方向是让 Worker 只承接本地输入和验证，另用 SQLite Durable Object 保存加密版本；保留单管理员边界，先在合成测试中证实读写、重启、并发及发布权限。这个方向不是本次发布的服务能力。
