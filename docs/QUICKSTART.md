# 本地试用 / Local quick start

在装有 Node.js 24 的机器上解压源码，在项目目录执行。macOS Terminal 或 Windows PowerShell 都可按这个顺序操作：

```sh
npm ci --ignore-scripts
npm run setup
npm run build
npm start
```

打开 http://127.0.0.1:8787。在本机编辑器打开生成的 `.env`，用 `SUBFLOW_ADMIN_PASSWORD` 的值登录。首次试用点击「载入示例」，再选择「仅转换，不保存」或「解析并保存」，不要用真实订阅做演示。浏览器中依次处理节点、调整规则、预览、下载。试用发布时要注意链接自身有访问权，不要发送到公共频道。默认只绑定本机，手机不能直接用上述本机地址连接。

Unzip the source, run the four commands with Node.js 24, and open the local URL. Sign in using the generated password in your own `.env`. Load the synthetic example to try the workflow without real credentials. Export produces a full private configuration; preview masks sensitive fields. This is a private local installation, not a hosted subscription service.

验收环境见验收报告。Windows/macOS 此处为操作说明，不应被理解为已在两端完成实机测试。
