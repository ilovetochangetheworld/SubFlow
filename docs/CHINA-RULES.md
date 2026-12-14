# 国内直连 / 海外代理

- 规则源：[MetaCubeX/meta-rules-dat](https://github.com/MetaCubeX/meta-rules-dat)，发布快照固定在提交 [113ba83f](https://github.com/MetaCubeX/meta-rules-dat/tree/113ba83fab9e7ac20a4ea7608764270ec7baa662)。
- 导出使用 [Mihomo 原生 rule-provider](https://wiki.metacubex.one/en/config/rule-providers/)，`format: mrs`。SubFlow 仓库和服务不再分发规则文件，不接第三方镜像，不将节点内容交给规则源。
- 中国大陆域名（`geo/geosite/cn.mrs`，domain，532882 字节）：SHA-256 `0b8c7c4d9773471991dd65737fdb16f3bf1baf2512c8b764d4c235318f01b7c6`。
- 中国大陆网段（`geo/geoip/cn.mrs`，ipcidr，24832 字节）：SHA-256 `fd433638fa52f50a68faa91e2899899f51c02cf31bb300a4720e976e2873147d`。
- SHA-256 供维护者核对上游样本；Mihomo 导出不声明客户端会校验此摘要。升级快照时应重新下载、核对文件并验证实机，缓存路径随版本变更。不将固定版本当作实时地理数据。
- 匹配顺序：手动规则 → 已启用的管理员规则库 → 本地直连 → 中国大陆域名 → 已知目的 IP（不主动解析域名）→ 代理兜底。分类错误可以用自定义精确域名规则覆盖；未命中的国内站点也可能走代理。
- 回退：规则中心切回「日常分流」，已有发布链接刷新后恢复原模板。启用之前建议先下载并在副本验证客户端和网络访问。

本地内核验收（不向合成代理节点发请求）：将上述两个文件分别保存为 `geosite-cn.mrs` 和 `geoip-cn.mrs`，以 `MIHOMO_BIN=/path/to/mihomo SUBFLOW_CHINA_MRS_DIR=/path/to/downloads npm run kernel` 测试。脚本先核对摘要并预填本地规则缓存，避免把首次联网下载当作格式验证。
