# Zhuyan SciMate · 科研工作伙伴

SciMate 让个人研究者和课题组与 Agent 在同一个项目里做研究。你在科研应用里登记一条待办，Agent 可以读取同一条记录；下一批观测暴露了遗漏，还可以把这次教训变成评测题，检验 Agent 的工作方法有没有改进。

[产品官网](https://zhuyantech.github.io/scimate-desktop/) · [桌面下载](#桌面下载) · [安装与校验](docs/installation.md) · [应用中心使用指南](docs/project-apps.md) · [更新日志](CHANGELOG.md)

![SciMate 科研项目总览。示例课题为城市树荫观测，页面显示研究问题、阶段、任务与下一项交付。](website/assets/research.webp)

## 从一条漏拍的现场记录开始

1. 在「城市树荫观测」项目启用「科研项目」应用，登记任务「补拍东段正午照片」。项目所有者将应用授权给本项目的 Agent。在会话中输入 `#` 选择「科研项目」，请它列出未完成的任务，打开返回的记录链接。
2. 西段也漏拍了，请 Agent 起草「补拍西段正午照片」。核对审批卡上的项目、标题和截止日期，提出操作的人确认后，成员刷新同一个应用即可看到新增待办。
3. 当复核变成每周的固定工作，应用中心的「用 AI 创建」可请选定的 Agent 做一张专属复核表，先用两行样例验收，再让它加上缺照片筛选。项目应用与专属工作台各自保存数据。两者之间需要显式传入样例或实现获授权的数据接入。[跟做完整示例](docs/project-apps.md)

SciMate 的这条改进路径得益于优秀的 **Penguin Harness** 及其 **RSI（递归自我改进）机制**。在自进化工作台，可针对漏报编题，选择 Agent 与模型，先评估，再启动默认优化。它会尝试调整该 Agent 的指引或技能，用同一评测集复测，得分严格提高才保留新版本，否则恢复原版本。你可以查看逐次分数与版本，再用新的现场记录复核。评测需要可用模型与相应技能，由使用者发起。[上游机制说明](source/packages/docs/content/self-improvement.zh.md)

## 桌面下载

0.1.0 安装器：[macOS · Apple Silicon](https://github.com/ZhuYanTech/scimate-desktop/releases/download/v0.1.0/scimate-desktop-darwin-arm64.dmg) · [macOS · Intel](https://github.com/ZhuYanTech/scimate-desktop/releases/download/v0.1.0/scimate-desktop-darwin-x64.dmg) · [Windows · x64](https://github.com/ZhuYanTech/scimate-desktop/releases/download/v0.1.0/scimate-desktop-win32-x64.exe) · [Linux · x86-64](https://github.com/ZhuYanTech/scimate-desktop/releases/download/v0.1.0/scimate-desktop-linux-x86_64.AppImage)。也可打开[平台选择器](https://zhuyantech.github.io/scimate-desktop/#desktop)。点击才下载。下载后对照本版 [SHA256SUMS](https://github.com/ZhuYanTech/scimate-desktop/releases/download/v0.1.0/SHA256SUMS)。

**首次打开**

- **macOS**：在苹果菜单 →「关于本机」确认芯片。打开对应 DMG，把 Zhuyan SciMate 拖到「应用程序」，再从那里双击。两个架构均使用 ad hoc 签名、未经 Apple 公证。如果 macOS 提示无法验证开发者，先核对官方 Release 来源与 SHA-256。若系统提供此选项，在「系统设置 → 隐私与安全性」找到刚刚被阻止的 Zhuyan SciMate，点「仍要打开」并确认。受管理设备可联系管理员。
- **Windows x64**：核对 EXE 的 SHA-256，运行安装程序。若 SmartScreen 提示无法识别的应用，确认文件来自本版官方 Release；设备策略允许时，点「更多信息 → 仍要运行」。安装完成后从开始菜单打开 **Zhuyan SciMate**。本版安装器未签 Authenticode。
- **Linux x86-64**：在下载目录运行 `chmod +x scimate-desktop-linux-x86_64.AppImage`，再运行 `./scimate-desktop-linux-x86_64.AppImage`。

首次打开桌面窗口，先填写称呼，选择个人或组织空间，按需填写组织资料，确认界面风格后进入项目。以后从相同安装位置打开即可继续。公开自动更新通道尚未启用。

## 独立部署

准备 macOS 或 Linux、Git、Node.js 24+ 和 npm。下载[独立服务源码包](https://github.com/ZhuYanTech/scimate-desktop/releases/download/v0.1.0/scimate-0.1.0-source.tar.gz)，校验后在下载目录执行。首次构建需访问 npm 仓库与 GitHub。

```sh
tar -xzf scimate-0.1.0-source.tar.gz
cd scimate-0.1.0
npm run setup
npm run build
npm start
```

打开服务机 `app/.data/首次设置.md` 中的一次性链接，认领管理员并设置密码。之后从 `http://localhost:7465` 登录。服务默认仅监听本机，远程访问与数据持久化见[安装说明](docs/installation.md)和[运行维护手册](docs/operations.md)。

## 更新与支持

- [首发说明](changelog/0.1.0/RELEASE.md)记录签名状态、实测范围及更新演练。[官网源码与预览](website/README.md)
- [GitHub Issues](https://github.com/ZhuYanTech/scimate-desktop/issues) 接受问题与建议。请附操作系统、使用方式、版本、复现步骤，提交前移除认领链接和凭据。
- [开发指引](AGENTS.md)和[运行维护手册](docs/operations.md)涵盖源码开发、端口、组织授权及兼容前端。
- SciMate 由 ZhuYanTech 发行，基于 PenguinHarness 0.2.22。上游代码采用 Apache-2.0，品牌、字体和第三方部件见各自声明。[项目 NOTICE](NOTICE.md) · [上游许可证](source/LICENSE) · [第三方声明](source/THIRD-PARTY-NOTICES.md)
