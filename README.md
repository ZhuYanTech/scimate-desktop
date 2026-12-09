# Zhuyan SciMate · 科研工作台

SciMate 让个人研究者和课题组在同一项目里拟定方案、分配任务、记录阶段交付。研究者可以在自己的电脑上打开桌面应用，也可以由课题组在自己的机器上部署服务，从浏览器进入个人或组织工作空间。

[SciMate 官网](https://zhuyantech.github.io/scimate-desktop/) · [桌面体验](#桌面体验) · [独立部署](#独立部署) · [科研项目](#启用科研项目) · [官网源码与预览](website/README.md) · [更新日志](CHANGELOG.md) · [反馈问题](https://github.com/ZhuYanTech/scimate-desktop/issues)

![SciMate 科研项目总览。示例课题为城市树荫观测，页面显示研究问题、阶段、任务与下一项交付。](website/assets/research.webp)

## 从一个课题开始

1. **写下问题与方案。** 在个人空间建立项目，或在组织空间为课题组建项目。在科研项目应用中写下要回答的问题和研究方案。
2. **安排阶段交付。** 为观测或分析任务指定负责人、状态与截止日期，把下一次复核设为里程碑。变更阶段时记录依据，方便后来加入的人了解进度。
3. **保留产出与引用。** 登记结果并附上资料链接。项目所有者也可以把已启用的应用授权给智能体；会话中用 `#` 选择应用，审核写入草稿后再保存到本项目。

## 桌面体验

0.1.0 目前提供 GitHub Actions 候选安装器，正式 Release 尚待发布。登录 GitHub，在下方构建页面的 **Artifacts** 中下载对应压缩包，解压后安装。首次打开时选择个人或组织空间并填写工作台资料。[打开候选构建](https://github.com/ZhuYanTech/scimate-desktop/actions/runs/47514495589)

| 系统 | Artifacts 中的名称 | 打开方式 |
| --- | --- | --- |
| macOS · Apple 芯片 | `candidate-darwin-arm64` | 打开 DMG，将应用拖到「应用程序」 |
| macOS · Intel | `candidate-darwin-x64` | 打开 DMG，将应用拖到「应用程序」 |
| Windows · x64 | `candidate-win32-x64` | 运行解压后的安装程序 |
| Linux · x64 | `candidate-linux-x86_64` | 给 AppImage 执行权限后启动 |

本轮工件将于 **2026-12-12 11:34–11:39 UTC** 陆续到期，候选尚待正式发行签名。工件过期或系统拦截时，可按下节从公开源码独立运行工作台。需要重建桌面安装器的维护者可在候选分支运行 `SciMate desktop installers` 工作流。[候选源码与工作流](https://github.com/ZhuYanTech/scimate-desktop/blob/651d82641e5480624f03e9d45efb088826f8250d/.github/workflows/scimate-desktop-build.yml) · [桌面构建与发行](docs/desktop-release.md)

## 独立部署

准备 macOS 或 Linux、Git、Node.js 24+ 和 npm。首次安装需要访问 npm 仓库与 GitHub。以下命令从公开仓库构建后端、CLI 与网页。

```sh
git clone --depth 1 https://github.com/ZhuYanTech/scimate-desktop.git
cd scimate-desktop
npm run setup
npm run build
npm start
```

打开服务机 `app/.data/首次设置.md` 中的一次性链接，设置管理员密码并完成工作台引导。以后从 `http://localhost:7465` 登录。服务数据默认保存在 `app/.data/`，可用 `TEAM_DATA_DIR` 指定持久目录。网关与内部后端默认仅监听回环；团队远程使用时为网关配置 HTTPS 反向代理或可信隧道，保留内部端口 `17465` 的回环访问限制。[运行、备份相关路径与密码重置](docs/operations.md)

## 启用科研项目

桌面候选随包带有科研项目应用。独立服务也可以导入同一应用。公开目录尚未提供正式包时，可从应用仓库构建 ZIP。

```sh
git clone --depth 1 https://github.com/ZhuYanTech/scimate-apps.git
cd scimate-apps/apps/research-pm
npm ci
npm run build
```

管理员在「插件·应用」的宿主应用包管理入口导入 `dist/research-pm-0.1.0.zip`。项目所有者选中目标项目，对「科研项目」执行「安装并启用」，成员即可进入总览。应用按项目保存记录；项目所有者可以单独授权智能体使用应用工具。[科研项目源码](https://github.com/ZhuYanTech/scimate-apps/tree/09780842d3f9018f21dad925fda6bcacd8da7558/apps/research-pm) · [应用接入、迁移与恢复](docs/project-apps.md)

## 更新与支持

- [更新日志](CHANGELOG.md)与[首发候选说明](changelog/0.1.0/RELEASE.md)记录部件版本和发行状态。
- [GitHub Issues](https://github.com/ZhuYanTech/scimate-desktop/issues) 接受问题与建议。请附操作系统、使用方式、提交或候选版本、复现步骤，提交前移除认领链接和凭据。
- [开发指引](AGENTS.md)和[运行维护手册](docs/operations.md)涵盖源码开发、端口、组织授权及兼容前端。
- SciMate 由 ZhuYanTech 发行，基于 PenguinHarness 0.2.21。上游代码采用 Apache-2.0，品牌、字体和第三方部件见各自声明。[项目 NOTICE](NOTICE.md) · [上游许可证](source/LICENSE) · [第三方声明](source/THIRD-PARTY-NOTICES.md)
