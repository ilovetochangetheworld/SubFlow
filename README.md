# SubFlow · One Subscription. Every Client.

**本地私有测试版 / Local private beta.** 当前只支持 **VMess → Mihomo**，不是多租户服务。仅导入你有权使用的配置。不要公开此服务、数据库、导出文件或发布链接。不要把真实节点和发布地址录进截图或终端日志。

## 先用合成示例体验

需要 Node.js 24（建议 24.12+）和 npm。进入源码目录，运行：

```sh
npm ci --ignore-scripts
npm run setup
npm run build
npm start
```

用本地编辑器打开新建的隐藏文件 `.env`，复制其中 `SUBFLOW_ADMIN_PASSWORD` 的值，在 **http://127.0.0.1:8787** 登录。不要换成 localhost，服务按来源限制访问。重复 setup 不覆盖现有文件。默认配置无需第三方账号和线上接口。

1. 快速转换 → 载入示例 → 仅转换，不保存：得到脱敏预览，不保存订阅。示例是 4 条合成数据，按连接参数去重后剩 3 条，不能实际联网。
2. 解析并保存 → 代理节点：把输入保存在加密工作区。多次导入可聚合。筛选按名称或地址包含匹配，不区分大小写；前缀不改变连接参数。
3. 规则中心：手动规则优先，其次是启用的管理员规则库，再到分流模板，最后 MATCH。规则库由管理员维护，每次成功保存获得新版本；冲突和无效更新不替换原版本。调整策略组和规则后保存。策略组为一个手选组，非多组编排。
4. 配置预览 → 复制或下载：**完整 YAML 含连接凭据**，只保存在受信任设备。应用检查结构；Mihomo 语法验证是单独的离线测试，并非每次点击都运行内核。
5. 发布管理：建立仅持有者可读的动态链接，**只显示一次**。新链接返回所选来源和这份独立配置的最新规则；旧链接仍返回工作区配置。链接不是不可变的历史快照。轮换会使旧链接失效；撤销后停止新下载，不会删除已下载的副本。默认地址仅供同一设备使用。

## 环境与运维

|变量|含义|
|---|---|
|SUBFLOW_ADMIN_PASSWORD|16–256 字符，建议使用 setup 生成的高熵密码。更改后重启，旧会话失效。|
|SUBFLOW_KEY|32 随机字节的 Base64 编码，加密 SQLite 工作区。**不要直接改值**，旧数据库会无法解密。|
|SUBFLOW_ORIGIN|唯一允许的浏览器 origin，默认 http://127.0.0.1:8787，不含路径和末尾斜杠。在反向代理后必须与浏览器 HTTPS origin 完全相同并保留 Host。|
|SUBFLOW_UPSTREAMS|默认留空，禁用远程导入与自动刷新。可填逗号分隔的自有 HTTPS 精确域名，不含端口、路径及通配符。修改后重启。|
|SUBFLOW_DATA_DIR|默认 ./data。停止服务后备份整个目录与单独保管的密钥。恢复到空目录后使用相同密钥重启。|
|SUBFLOW_BIND / PORT|默认 127.0.0.1 / 8787。更改端口必须同步修改 SUBFLOW_ORIGIN。|

远程订阅要求 HTTPS 默认端口、所有 DNS 结果为许可的公网地址、返回 200、无重定向、无压缩、有效 UTF-8 文本。每份源上限 512 KiB、1000 个节点；最多 32 个订阅与 32 条发布，聚合不超过 1000 个节点，工作区密文不超过 4 MiB。手动或自动刷新失败都会保留上次成功数据，已发布链接不会因此变成空配置。网络超时 8.5 秒，进程同时最多 3 个出站请求；同一来源 IP 每分钟最多 300 次请求，登录最多 12 次。若在反代后部署，应用只识别直连对端 IP，请在反代配置可信请求控制并禁止记录 /s/ 路径。切勿让任意访客使用此管理后台。

远程源默认仅手动刷新。每个远程源可明确启用 1、6 或 24 小时刷新间隔；停用源会暂停其定时刷新，重新启用后重新计时。服务运行时每 30 秒查找最早到期的源，每次只调度一个，服务重启后恢复原计划并逐个处理到期来源；界面显示的是预计最早刷新时间，不是承诺的完成时刻。没有运行实例时不会刷新。失败会记录尝试时间与状态，并等到下一周期，不会持续重试。读取任何远程内容都走相同的 HTTPS 出站约束。

默认 SQLite 单工作区和单个服务进程，不能将同一工作区配置为多副本，管理员之间不隔离。需要多个用户时，每人独立实例、访问边界、密钥及数据卷。未提供密钥热轮换、多租户、自动拉取外部规则或历史版本回滚、Workers 适配或生产部署。

### Docker（可选；需本机 Docker Compose）

先执行上面的 `npm run setup` 或安全地配置同等环境。不要同时运行本机 Node 服务与容器占用同一端口。

```sh
docker compose config --quiet
docker compose up --build -d
docker compose ps
docker compose down
```

容器用独立命名卷而非本机 ./data。停止容器时保留数据卷；更换环境文件之前备份密钥。默认端口只绑定本机。`npm run docker:smoke` 使用 Docker 在 localhost 独立随机端口启动镜像，测试登录、合成导入、导出和重启后的持久化，不读取项目 .env。该检查由 CI 执行；实际运行结果以 CI 或本机验收报告为准。

Cloudflare Workers 不是本版本的运行目标：[平台验证边界](docs/WORKERS.md)。

### 校验

```sh
npm run check
npm audit
# 首次下载 Chromium 或通过 CHROMIUM 指定可信的本机浏览器可执行文件
npx playwright install chromium
npm run e2e
# 可选：设置可信 Mihomo 本机绝对路径；不会下载或启动代理服务
MIHOMO_BIN=/path/to/mihomo npm run kernel
```

`check` 包含 TypeScript、ESLint、Node 单元/HTTP 集成测试、Core 行覆盖门槛 90% 与 Vite 构建；不包含真实联网、容器执行、浏览器和内核。见 [验收报告](ACCEPTANCE_REPORT.md)、[API](docs/API.md)、[安全边界](docs/SECURITY.md)、[设计依据](docs/RESEARCH.md)。

## English quick start

Private, single-admin VMess-to-Mihomo beta. With Node 24 and npm, run the four setup commands above. Read the generated `.env` **locally** and use its admin password at http://127.0.0.1:8787. Keep the encryption key separate from your data backup. Never share your environment file. For a safe trial choose 快速转换 → 载入示例 → 仅转换，不保存. This uses fake endpoints and does not persist the sample. 解析并保存 saves the source, then 代理节点 filters and prefixes names. In 规则中心, custom rules are matched before the optional local rule catalog and the selected preset; 策略组 renames the single manual group. 配置预览 masks credentials, but exports contain them. 发布管理 creates a bearer URL shown once; new links expose only their profile’s selected sources and rules; legacy links keep following the workspace. Rotate or revoke it if disclosed.

Remote import is disabled unless the administrator sets exact approved HTTPS hostnames in SUBFLOW_UPSTREAMS. Only uncompressed UTF-8 input up to 512 KiB is accepted. Refresh is manual by default; opted-in sources can run on a 1/6/24-hour cadence. Failures retain the last good data. Isolate outbound networking and disable request-path logging before any reverse-proxy deployment. Use separate installations for separate users. Do not expose this beta publicly. The optional Docker instructions use an independent volume; Workers is not supported. Run npm run check to reproduce the local quality gate; the separate kernel command tests synthetic files with a trusted local Mihomo executable, not endpoint connectivity.

Browser E2E: run `npm run build`, then `npx playwright install chromium` and `npm run e2e`. Alternatively set CHROMIUM to a trusted local executable. The synthetic test uses temporary in-memory workspaces and only loopback app traffic at 1440 and 390 px. No user credentials, screenshots or traces are needed.

### 国内直连 / 海外代理（可选）

规则中心可选择「国内直连 / 海外代理」。自定义规则、已启用的管理员规则库优先；随后是局域网 / 回环直连、MetaCubeX 中国大陆域名和 IP 规则直连、其余走代理。IP 规则不为匹配专门触发 DNS 查询；第三方数据是分类参考，不保证覆盖每个国内服务或区分所有专线和共享 CDN。

配置只引用上游的固定版本，不内嵌、不镜像、不自动追随 `latest`，也不会把订阅或节点凭据发送给规则源。规则文件由 Mihomo 客户端经配置中的代理组下载，初次需要节点和上游可达。SubFlow 的本地检查器遇到外部规则时提示无法判定，不伪造命中结果。切换工作区模板时，只会影响跟随工作区的旧链接。独立链接在发布管理中各自设置模板。详见[规则来源与验证](docs/CHINA-RULES.md)。

### 一份配置，一条订阅 URL

在「发布管理 → 新建发布」里勾选一个或多个**订阅来源**，为这份配置设置分流模板及自定义规则，然后生成私有 HTTPS URL。把 URL 作为远程配置导入 Clash Verge Rev 或其他 Mihomo 客户端，也可单独下载同一份 YAML。当前不支持在单个来源内逐个勾选节点。

编辑独立配置不会换 URL，也不影响其他配置的规则或来源选择。若两份配置选了同一个来源，该来源刷新后的节点会同时更新。工作区的全局模板、自定义规则库、筛选和来源启停不控制独立配置；关闭远程来源仍暂停它的自动刷新。被发布配置引用的来源不能直接删除，须先解除引用。旧版 URL 保留原行为，不自动迁移。链接含访问权限，只会在创建或轮换时显示。
