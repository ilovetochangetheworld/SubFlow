# SubFlow: Cloudflare Workers 兼容性验证

**结论：当前 Node/Docker 版不能原样部署到 Workers。若要迁移，希望保持现有 4 MiB 工作区上限，优先验证 SQLite-backed Durable Object；Workers 首版保留粘贴/文件导入，远程拉取默认关闭。** 本文基于应用源码 `f742ad1c1bb99cb22c5585cff40222d38e0d15be`（与 `b4dfca4281a0ee90fbf49ea74f97c7edc47e5d35` 的 `src/` 相同）和一个只在本地运行的合成数据实验。没有部署、访问 Cloudflare 账号、使用账号凭据，也没有向任何订阅服务发请求。

## 本地证据，不等同云上验收

| 验证项 | 观察 |
| --- | --- |
| `node:sqlite` | 模块可导入，`typeof DatabaseSync === 'function'`；但 `new DatabaseSync(':memory:')` 抛出 `Illegal constructor`。现有 `openStore` 在建表前即依赖这个构造函数。与 [Cloudflare 的 SQLite stub 说明](https://developers.cloudflare.com/workers/configuration/compatibility-flags/#enable-nodesqlite-module) 一致。 |
| SQLite-backed DO | 单行存入 **4,194,304 字节（4 MiB）** BLOB；旧版本条件更新影响 0 行；两次并发写同一版本时只有 1 次成功。销毁并重建本地 workerd 后，仍返回版本 2，BLOB 大小与完整 SHA-256 一致（一次运行 SHA-256 为 `dee0a2e3c0193e11a7654befca730739182b3b48b0e899c8bc3a49923a80188e`；摘要取决于哪次并发写成功）。[官方 DO SQL 单行/BLOB 上限为 8 MB](https://developers.cloudflare.com/durable-objects/platform/limits/#sql-storage-limits)。 |
| D1 | 32 字节 BLOB 使用绑定 API 通过同样的版本检查与重启验证。**本地 D1 甚至接受了 4 MiB，但 [官方 D1 生产单行/BLOB 上限](https://developers.cloudflare.com/d1/platform/limits/)是 2,000,000 字节，不能依赖模拟器结果。** D1 方案需缩小上限或分块，并为一次提交的版本指针和分块提供原子更新；相关设计和云上行为均未验证。 |

## 必须改动的边界

- **入口与静态资源。** [`src/server/index.ts`](../src/server/index.ts) 依赖启动进程、数据目录、监听和信号；[`src/server/app.ts`](../src/server/app.ts) 用运行目录中的 `dist/` 供静态文件。换为 Workers 请求入口和 [Static Assets](https://developers.cloudflare.com/workers/static-assets/)，保证 `/api/*` 与 `/s/*` 不走 SPA 静态兜底。`node:http` 并非完全不可用：官方支持 [`httpServerHandler`](https://developers.cloudflare.com/workers/runtime-apis/nodejs/http/#httpserverhandler)，但它不移植本地持久化、进程生命周期或鉴权状态。优先保留转换 Core，给 HTTP 和存储单独做适配；Core 包及完整应用未在此实验运行。
- **存储与密钥。** [`src/server/store.ts`](../src/server/store.ts) 保存 AES-256-GCM 加密的单工作区 BLOB，用 `rev` 防并发覆盖。DO 适合保留此形状；实现时继续显式校验 `rev`，保留加密、版本化格式与错误语义，密钥通过 [Workers Secret binding](https://developers.cloudflare.com/workers/configuration/secrets/) 提供，不进入代码、SQL 或日志。先用合成数据验证 Node → DO 导入、错误密钥拒绝、回滚与恢复路径。上表只是持久化形状与并发语义的验证，不是加密迁移验证；若以后选择 D1，参考 [D1 `batch()`](https://developers.cloudflare.com/d1/worker-api/d1-database/#batch) 及其事务边界。
- **鉴权与发布。** 当前登录会话及限速桶存在 Node 进程内的 `Map`，不能用于跨地域/实例的一致认证和会话注销。优先将会话摘要、过期/撤销、严格登录限速放在内部 DO，或管理员路由用 Cloudflare Access（验证 [Access 身份/JWT](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/#cloudflare-workers-example)）；[Workers 限速绑定](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) 按位置近似计数，不能作为严格全局限速。若需保留现有 `/s/:token` 给不支持 Access 登录的客户端使用，要与管理员认证分离：高熵、仅存摘要的可撤销链接、`private, no-store`、不记录完整 URL/令牌；保留管理写请求同源验证及会话设计。本地探针没有部署或验证这些策略。
- **远程拉取。** [`src/server/remote.ts`](../src/server/remote.ts) 同时限制 HTTPS 与授权域名、验证所有 DNS 地址，再连接已校验的字面 IP，并保持原 Host/SNI/TLS 证书验证，另有拒绝重定向、超时及大小限制。普通 Workers `fetch` 不承诺同一连接绑定；[`resolveOverride`](https://developers.cloudflare.com/workers/runtime-apis/request/) 仅对符合 zone 约束的主机生效，不是任意第三方订阅域名的等价替换。默认无远程能力；需求成立时，保留受控 Node 出口服务，并在服务端独立执行相同边界和审计要求。不要把远程导入改成无约束 `fetch`。此实验未做 DNS/TLS/公网诊断，也未改变现有 Node 保护。

## 复现

在 Node `v24.24.0`、Miniflare `5.20261208.1`、workerd `1.20261208.1` 上验证。Worker 兼容日期 `2026-07-01`，显式 `nodejs_compat`。从仓库根目录：

```sh
cd docs/workers-probe
npm ci --ignore-scripts --no-audit --no-fund
node workers-probe.mjs
```

[npm 锁文件](workers-probe/package-lock.json)仅用于可复现实验，不是 SubFlow 运行依赖；安装需访问 npm registry，运行时只允许本地回环、关闭 telemetry 与 dev registry、拦截 Worker 出站，不读取 SubFlow 配置或真实订阅。探针 [workers-probe.mjs](workers-probe/workers-probe.mjs) 在专用临时目录创建本地数据，退出时清理；脚本不是生产应用、不能部署。预计输出 `Illegal constructor`、DO 4 MiB、D1 32 B、两处重启状态、D1 的 4 MiB 本地观察，以及最终 `PASS`。快速复测结果若不同，首先核对锁定版本；D1 生产支持始终按官方限制判断。
