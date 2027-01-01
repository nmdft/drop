# Drop 临时快传

用四位取件码或二维码，在手机和电脑之间临时传递文件与文字。

**[在线体验](https://drop.nmdft.cn)** · [部署自己的 Drop](#部署自己的-drop)

## 怎么用

1. 输入文字、粘贴截图或选择文件，生成四位取件码与二维码。
2. 在另一台设备输入四位码、扫码或打开链接，即可领取。
3. 有效期内可重复领取，发送者也可以随时撤销。

## 特性

- **无需注册**：打开即用，支持浅色／深色主题自动跟随系统。
- **文字与文件**：文字最大 **1MB**，文件最大 **300MB**，支持并发分块传输与自动重试。
- **零服务器运维**：基于 EdgeOne Makers 云函数和 Blob 存储，无需自备服务器或数据库；已存容量达到 **700MB** 后，单文件上限自动降为 **10MB**。

> 传输全程使用 HTTPS，但四位码不是密码、存储内容未做端到端加密，请勿上传敏感信息。

## 部署自己的 Drop

1. **Fork 本仓库**，在 **EdgeOne Makers** 中从 Git 导入，选择 `main` 分支。
2. 核对构建设置并点击部署：

   | 设置 | 内容 |
   | --- | --- |
   | 安装命令 | `npm ci` |
   | 构建命令 | `npm run build` |
   | 输出目录 | `dist` |
   | Node.js | 20+ |

3. 打开平台提供的 HTTPS 地址（或绑定自有域名），试一次发送、领取与撤销。过期内容由平台定时任务（每日 03:23）物理清理。

## 本地开发

需要 Node.js 20+：

```sh
npm ci
npm test
npm run build
```

<details>
<summary>维护与故障排查</summary>

- 不要清空 Blob 的 `config/`，丢失站点密钥会使旧凭证失效。
- 云函数异常退出留下超过 **3 分钟**的残留锁会自动回收。如遇异常损坏锁导致持续无法写入，暂停流量并等待 3 分钟后执行：

  ```sh
  EDGEONE_PROJECT_ID=your-project-id EDGEONE_PAGES_API_TOKEN=your-token node scripts/locks.mjs --reset-after-pausing-site
  ```

</details>

## 开源协议

本项目采用 [MIT License](LICENSE) 开源，按现状提供，不附带担保。欢迎通过 Issues 或 PR 反馈；敏感安全问题请按 [SECURITY.md](SECURITY.md) 私下报告。

存储依赖 `@edgeone/pages-blob`（MIT），本项目与腾讯／EdgeOne 无官方隶属关系。
