# SubFlow 选型研究：为什么不直接 Fork 转换器

**结论：首版独立实现有明确能力边界的 TypeScript Core；不复用上游转换器代码，也不打包第三方规则全集。** 目标不是覆盖最多协议，而是让用户在发布前看见每个节点的去向、参数是否保留、哪条规则将生效。Sublink Worker 的 MIT 许可和部署适配能力值得肯定，但最小可复现实验表明，直接沿用它的解析对象会过早丢失一种连接语义。要实现本产品的诊断、私有发布和密钥隔离，仍须重做输入、校验、存储及 UI 边界。

## 取证范围和口径

2026-12-14 调查；以下版本日期均为 UTC。获取了指定 8 个仓库的默认分支 HEAD、完整递归树、归档标识和 latest release 元数据（若有）；全部树未截断且与对应 HEAD 相符。按提交号读取 56 个文件样本（含许可、实现、测试和工作流），按 Git blob 哈希与文件树核对。表格首列及下文源码均链接固定提交。latest 可能是滚动标签，不能用作内容校验。时间说明维护信号，不代表 SLA；未把星数作为质量或安全证据。

| 仓库及固定快照 | HEAD · 提交日期 | 根许可文本 | 发布/维护信号 |
|---|---|---|---|
| [7Sageer/sublink-worker](https://github.com/7Sageer/sublink-worker/tree/082994395011aa139aa96bb1e6f928520fccb946) | `0829943950` · 2026-12-01 | [MIT](https://github.com/7Sageer/sublink-worker/blob/082994395011aa139aa96bb1e6f928520fccb946/LICENSE) | [v2.5.0](https://github.com/7Sageer/sublink-worker/releases/tag/v2.5.0) · 2026-11-21 |
| [sub-store-org/Sub-Store](https://github.com/sub-store-org/Sub-Store/tree/9a564f1c4dd68c353902a25be8319c1bbb1af68f) | `9a564f1c4d` · 2026-12-12 | [AGPL-3.0](https://github.com/sub-store-org/Sub-Store/blob/9a564f1c4dd68c353902a25be8319c1bbb1af68f/LICENSE) | [2.44.51](https://github.com/sub-store-org/Sub-Store/releases/tag/2.44.51) · 2026-12-12 |
| [tindy2013/subconverter](https://github.com/tindy2013/subconverter/tree/a0d4eab28cb8b6c782d4ce5c3a918de4829b4a72) | `a0d4eab28c` · 2026-07-08 | [GPL-3.0](https://github.com/tindy2013/subconverter/blob/a0d4eab28cb8b6c782d4ce5c3a918de4829b4a72/LICENSE) | [v0.9.0](https://github.com/tindy2013/subconverter/releases/tag/v0.9.0) · 2024-04-08 |
| [tbxark/sub-store-convert](https://github.com/tbxark/sub-store-convert/tree/4595d538352df628d2b22dddedfb4fe01aa03bdb) | `4595d53835` · 2026-12-13 | [MIT](https://github.com/tbxark/sub-store-convert/blob/4595d538352df628d2b22dddedfb4fe01aa03bdb/LICENSE) | [v2.44.51](https://github.com/tbxark/sub-store-convert/releases/tag/v2.44.51) · 2026-12-13 |
| [MetaCubeX/meta-rules-dat](https://github.com/MetaCubeX/meta-rules-dat/tree/4178770badecb1b349fbcd62c737e0d7a2079729) | `4178770bad` · 2026-06-05 | [GPL-3.0](https://github.com/MetaCubeX/meta-rules-dat/blob/4178770badecb1b349fbcd62c737e0d7a2079729/LICENSE) | [latest](https://github.com/MetaCubeX/meta-rules-dat/releases/tag/latest) · 2026-12-13 |
| [Loyalsoldier/clash-rules](https://github.com/Loyalsoldier/clash-rules/tree/a3e81203072fad94597cae674260f3f19d55ee10) | `a3e8120307` · 2026-11-03 | [GPL-3.0](https://github.com/Loyalsoldier/clash-rules/blob/a3e81203072fad94597cae674260f3f19d55ee10/LICENSE) | [202612132234](https://github.com/Loyalsoldier/clash-rules/releases/tag/202612132234) · 2026-12-13 |
| [ACL4SSR/ACL4SSR](https://github.com/ACL4SSR/ACL4SSR/tree/ecd741b702ad91225cd83303f6854cc1a43dc696) | `ecd741b702` · 2026-12-11 | [CC-BY-SA-4.0](https://github.com/ACL4SSR/ACL4SSR/blob/ecd741b702ad91225cd83303f6854cc1a43dc696/LICENCE) | 未查得 latest release，见提交记录 |
| [blackmatrix7/ios_rule_script](https://github.com/blackmatrix7/ios_rule_script/tree/0b6897dc17e0c513d25449c935a9694818e32f0c) | `0b6897dc17` · 2026-10-27 | [GPL-2.0](https://github.com/blackmatrix7/ios_rule_script/blob/0b6897dc17e0c513d25449c935a9694818e32f0c/LICENSE) | 已归档，排除 |

查看代码与运行测试分开记录。这里只运行了下述对照探针，未执行八个项目的测试套件，没有对在线服务进行安全探测，也没有将公开示例当成真实可用的代理。所有上游 UI 观察基于可查源文件与工作流，并非可用性实测。许可证列是根文本识别，不是所有内嵌文件、二进制和数据来源的授权结论。

## 关键实验：在信息被折叠前诊断

实验对象：[parseVmess](https://github.com/7Sageer/sublink-worker/blob/082994395011aa139aa96bb1e6f928520fccb946/src/parsers/protocols/vmessParser.js#L28-L94) 及其唯一导入 [utils.js](https://github.com/7Sageer/sublink-worker/blob/082994395011aa139aa96bb1e6f928520fccb946/src/utils.js)。Node 24.24.0，仅读取两份经过哈希核验的上游模块及模块元数据，无需安装依赖。脚本内构造保留域名与合成标识，无真实凭据、无网络连接。以下是对函数返回值的断言，不是对 Mihomo 能否联网的推断。

| 输入差异 | 观察到的结果 | SubFlow 验收约束 |
|---|---|---|
| 中文名称、字符串端口、普通 TCP | 名称保留，端口转为数字 | 正常输入的类型与显示名称都需稳定 |
| WS + TLS，Host 与 SNI 不同 | 传输类型、路径、Host、SNI 分别保留 | 不以一个域名覆盖另一个 |
| gRPC 路径 | 正确映射服务名 | 若目标未实现，明确提示不支持，不隐式降级 |
| 两条 URI 的外层 Base64 | 还原相同顺序、相同内容的两行 | 单条异常不应掩盖其他行的结果 |
| 仅把 `net` 从 `tcp` 改成合成的 `future-transport` | **两个返回对象深度相等**，未知值未携带到输出 | 先校验原始字段再生成 IR；不支持时阻止相关产物发布，反馈行号及原因 |

**可复验**：将同目录的 `fork-probe.mjs` 与一份干净的、只读的 `sublink-worker/` 检出放在同一测试目录，检出版本 `082994395011aa139aa96bb1e6f928520fccb946`。在该目录执行：

```sh
node --permission --allow-fs-read=./fork-probe.mjs --allow-fs-read=./sublink-worker ./fork-probe.mjs ./sublink-worker
```

退出码 0 表示上述观察成立，**包括识别到信息折叠**，不表示上游满足本产品的严格诊断要求。脚本对两个上游文件固定 SHA-256，版本不匹配会中止。该结果只适用于此快照的解析函数，不能推出其他版本或完整服务的所有输出行为。若未来改用 Fork，至少先验证能在进入该函数前执行独立的输入检查，并在 Web、服务端和回滚版本上保持一致。

## 四种转换器：借鉴什么、放弃什么

### 1. Sublink Worker：借它的验证矩阵，不接管它的整套运行时

- [分派表](https://github.com/7Sageer/sublink-worker/blob/082994395011aa139aa96bb1e6f928520fccb946/src/parsers/ProxyParser.js)将 VMess、SS、VLESS、Trojan、Hysteria2 等解析器与远程获取放在同一入口；[Builder](https://github.com/7Sageer/sublink-worker/blob/082994395011aa139aa96bb1e6f928520fccb946/src/builders/BaseConfigBuilder.js#L24-L86)还承担输入识别与整段配置解析。[Clash 输出](https://github.com/7Sageer/sublink-worker/blob/082994395011aa139aa96bb1e6f928520fccb946/src/builders/ClashConfigBuilder.js#L652-L702)会组装规则提供者、清理并验证组。复用广度有利于快速支持多协议，但对首版要求的离线纯函数和诊断溯源，拆分比包一层 API 更可控。
- [Hono 入口](https://github.com/7Sageer/sublink-worker/blob/082994395011aa139aa96bb1e6f928520fccb946/src/app/createApp.jsx#L1-L32)组合 JSX、配置、短链和不同 Builder；[配置服务](https://github.com/7Sageer/sublink-worker/blob/082994395011aa139aa96bb1e6f928520fccb946/src/services/configStorageService.js#L27-L56)序列化 JSON 后以可选 TTL 写入 KV。仓库另有 Cloudflare KV、Redis、内存等适配器。借用接口分离思路，不把 KV 的 TTL 当作凭据加密或实时撤销。[表单](https://github.com/7Sageer/sublink-worker/blob/082994395011aa139aa96bb1e6f928520fccb946/src/components/Form.jsx#L45-L124)折叠高级选项，首用轻；多源维护和规则解释应独立成视图。
- [客户端矩阵](https://github.com/7Sageer/sublink-worker/blob/082994395011aa139aa96bb1e6f928520fccb946/.github/workflows/client-compat.yml#L14-L30)与[实测脚本](https://github.com/7Sageer/sublink-worker/blob/082994395011aa139aa96bb1e6f928520fccb946/scripts/check-clients.js#L83-L104)会生成配置并交给真实客户端检查；固定 Mihomo 版本，部分最新版本作为非阻断预警。[回归样例](https://github.com/7Sageer/sublink-worker/blob/082994395011aa139aa96bb1e6f928520fccb946/test/issue-297-vmess-network.test.js)说明不同客户端同名字段不一定同义。建议 SubFlow 先固定一个目标内核，区分结构检查、内核加载和实际连通性。

### 2. Sub-Store：值得学习的处理管线，不能原样引入脚本机制

[预处理及解析](https://github.com/sub-store-org/Sub-Store/blob/9a564f1c4dd68c353902a25be8319c1bbb1af68f/backend/src/core/proxy-utils/index.js#L53-L122)先尝试上一次成功的解析器，再回退遍历；[处理器](https://github.com/sub-store-org/Sub-Store/blob/9a564f1c4dd68c353902a25be8319c1bbb1af68f/backend/src/core/proxy-utils/index.js#L146-L221)支持脚本，[生产器](https://github.com/sub-store-org/Sub-Store/blob/9a564f1c4dd68c353902a25be8319c1bbb1af68f/backend/src/core/proxy-utils/index.js#L439-L483)按目标筛选。Clash Meta、Surge、sing-box 等分别输出。[下载缓存准入](https://github.com/sub-store-org/Sub-Store/blob/9a564f1c4dd68c353902a25be8319c1bbb1af68f/backend/src/utils/download.js#L87-L119)体现先确认有可用节点再缓存；[Mocha 样例](https://github.com/sub-store-org/Sub-Store/blob/9a564f1c4dd68c353902a25be8319c1bbb1af68f/backend/src/test/proxy-parsers/pipeline.spec.js)覆盖 Base64、完整文档和归一化。借鉴分层和案例分类，采用显式、有限、可重放的处理动作；在 UI 中展示过滤/合并/不兼容三类数量，不注入脚本。运行时依赖应用上下文、缓存与平台 API，不能视为可直接搬入 Workers 的纯库。AGPL-3.0 组件或修改版在网络服务中的义务应独立审查，本版不引入。

### 3. subconverter：成熟模板逻辑是参照，不把 C++ 服务引入请求链

[节点构造](https://github.com/tindy2013/subconverter/blob/a0d4eab28cb8b6c782d4ce5c3a918de4829b4a72/src/parser/subparser.cpp#L28-L78)统一公共属性，再映射协议细节；[分组和导出](https://github.com/tindy2013/subconverter/blob/a0d4eab28cb8b6c782d4ce5c3a918de4829b4a72/src/generator/config/subexport.cpp#L195-L242)按目标生成不同配置；[规则合并](https://github.com/tindy2013/subconverter/blob/a0d4eab28cb8b6c782d4ce5c3a918de4829b4a72/src/generator/config/ruleconvert.cpp#L125-L144)区分覆盖和追加。[模板渲染](https://github.com/tindy2013/subconverter/blob/a0d4eab28cb8b6c782d4ce5c3a918de4829b4a72/src/handler/interfaces.cpp#L773-L815)、[文件缓存](https://github.com/tindy2013/subconverter/blob/a0d4eab28cb8b6c782d4ce5c3a918de4829b4a72/src/handler/webget.cpp#L300-L326)与[跨平台构建](https://github.com/tindy2013/subconverter/blob/a0d4eab28cb8b6c782d4ce5c3a918de4829b4a72/.github/workflows/build.yml)更适合原生服务/容器。构建矩阵不能证明客户端兼容。借鉴模板与数据分离，让用户预览规则次序和最终兜底；不转发私有订阅给第三方转换站，不绑定本地文件缓存和动态模板执行。如需分发 GPL 组件另审对应源码等义务。

### 4. sub-store-convert：外层 MIT 不代表被打包实现也按 MIT 授权

[子模块](https://github.com/tbxark/sub-store-convert/blob/4595d538352df628d2b22dddedfb4fe01aa03bdb/.gitmodules)固定的 Sub-Store 提交是 `9a564f1c4dd68c353902a25be8319c1bbb1af68f`，与本次核验的 AGPL 快照相同。[入口](https://github.com/tbxark/sub-store-convert/blob/4595d538352df628d2b22dddedfb4fe01aa03bdb/packages/core/src/index.js#L1-L52)直接导入其预处理、解析和输出，并有远程下载能力；[esbuild](https://github.com/tbxark/sub-store-convert/blob/4595d538352df628d2b22dddedfb4fe01aa03bdb/packages/core/esbuild.config.js#L28-L48)启用打包。另有 Hono 服务、CLI、嵌入式接口和 Workers 配置，[Go 测试](https://github.com/tbxark/sub-store-convert/blob/4595d538352df628d2b22dddedfb4fe01aa03bdb/packages/embed/convert_test.go)覆盖三种目标和未知目标。可学习多入口共享一套核心与[依赖升级流程](https://github.com/tbxark/sub-store-convert/blob/4595d538352df628d2b22dddedfb4fe01aa03bdb/.github/workflows/update-vendor.yaml)，不要把它当作规避上游许可或隔离私有数据的快捷方式。未对其完整依赖及打包产物作法律判断。

## 四个规则源：更新频率、语义和来源分别验证

| 项目 | 实际文件与观察 | 对产品的影响 |
|---|---|---|
| MetaCubeX | [工作流](https://github.com/MetaCubeX/meta-rules-dat/blob/4178770badecb1b349fbcd62c737e0d7a2079729/.github/workflows/run.yml#L30-L115)聚合多个仓库，排序、消冗并生成多格式产物。[SteamCN 步骤](https://github.com/MetaCubeX/meta-rules-dat/blob/4178770badecb1b349fbcd62c737e0d7a2079729/.github/workflows/run.yml#L139-L145)仍引用已归档的 ios_rule_script。 | 活跃构建不等于所有数据新鲜。不要单看最新发布时间；记录组成源、版本和失效范围。滚动 latest 不是不可变版本。 |
| Loyalsoldier | [生成流程](https://github.com/Loyalsoldier/clash-rules/blob/a3e81203072fad94597cae674260f3f19d55ee10/.github/workflows/run.yml#L36-L109)按类别输出 payload；对若干列表区分精确域名与后缀，另行处理 CIDR。默认分支以工作流为主，产物通过 release 分发。 | 同样使用部分 Loyalsoldier 数据的不同发布源不一定相互独立。避免未经语义校验自动互换；代码许可不自动解决输入数据授权。 |
| ACL4SSR | [INI 模板](https://github.com/ACL4SSR/ACL4SSR/blob/ecd741b702ad91225cd83303f6854cc1a43dc696/Clash/config/ACL4SSR_Online_Full.ini#L12-L56)按顺序连接规则源、策略与组；[Python 测试](https://github.com/ACL4SSR/ACL4SSR/blob/ecd741b702ad91225cd83303f6854cc1a43dc696/scripts/tests/test_mrs_domain_patterns.py#L15-L52)覆盖精确/后缀映射；[流水线](https://github.com/ACL4SSR/ACL4SSR/blob/ecd741b702ad91225cd83303f6854cc1a43dc696/.github/workflows/update.yml)构建 MRS。 | 模板图比手改 INI 直观。保留有序优先级，校验组引用与空组。若采用 CC BY-SA 改编内容，需处理署名、变更说明、相同方式共享及来源边界。 |
| blackmatrix7 | 归档标志为 true。[Classical](https://github.com/blackmatrix7/ios_rule_script/blob/0b6897dc17e0c513d25449c935a9694818e32f0c/rule/Clash/Apple/Apple_Classical.yaml#L1-L16) 与 [Domain](https://github.com/blackmatrix7/ios_rule_script/blob/0b6897dc17e0c513d25449c935a9694818e32f0c/rule/Clash/Apple/Apple_Domain.yaml#L1-L16) 同题材但表达不同；[额外声明](https://github.com/blackmatrix7/ios_rule_script/blob/0b6897dc17e0c513d25449c935a9694818e32f0c/README.md#L7-L16)另有转载和研究使用限制。 | 不用作长期更新源，不打包其规则、重写和脚本。即使根目录有 GPL-2.0 文本也不推断所有材料均可再分发。 |

## 对 P0 的具体约束（决策建议，不是通过记录）

1. **输入与发布不共享权限。** 纯 Core 只消费已获取的有界文本。服务层负责鉴权、限定允许的 HTTPS 来源、实际连接地址检查、响应上限与超时。拒绝隐式嵌套取回和脚本。任何日志只记分类和计数，禁止记录真实源、节点或发布凭据。
2. **语义先于序列化。** 规范化后按连接身份去重，名称不参与连接身份；Host、SNI、路径、传输或认证差异不能误合并。组引用必须有效；检查用户规则有序且仅一条末尾兜底。字段不支持要在丢失前产生可定位诊断。不要让含糊的“转换成功”覆盖被跳过的输入。
3. **规则与配置独立。** 首版默认使用自写规则与合成样例。若启用外部规则，先完成来源及再分发审核，固定来源和内容摘要，验证大小、格式、规则类别、数量及变化幅度；在暂存版本上测试再原子切换，失败留用旧版本并标明过期。首次失败不得伪装为已有可用版本。未满足上述条件时关闭自动更新入口。公共缓存不得包含私有数据。
4. **交付验证。** 对合法样本、未知字段、同名不同连接和无可用节点分别留回归测试；对实际产物运行固定版本 Mihomo，仅报告真实执行过的检查。Node/SQLite 的可用性不等于 Workers/D1 的可用性。上线前独立审查凭据生命周期、租户/管理员边界、数据备份、真实内核与部署适配。
5. **命名。** 已有[同名的订阅费用管理工具](https://github.com/ridemountainpig/subflow)，用途不同。SubFlow 暂作内部代号，公开发布前单独核对目标市场商标、域名、包名和平台名称；此处不是名称可注册性结论。

