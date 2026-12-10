# SciMate 0.1.0 首发说明

SciMate 是一个随项目持续改进的科研工作伙伴。研究者在项目应用中登记现场补测任务，授权 Agent 读取同一条记录或起草下一项待办。提出操作的人确认后，团队成员便能在同一应用里看到新记录。

应用中心围绕项目选用少量工具。需要自己的现场复核表时，可以让 Agent 在应用中心创建专属工作台，再拿真实需求迭代。感谢优秀的 **Penguin Harness** 及其 **RSI（递归自我改进）机制**：研究者可以把漏报写成评测题，发起默认优化，用同一组题检验 Agent 的指引或技能。分数严格提高才保留新版本。详情见[树荫观测使用示例](../../docs/project-apps.md)。

## 下载与首次运行

| 平台 | 0.1.0 安装器 | 首次启动 |
| --- | --- | --- |
| macOS Apple Silicon | [DMG](https://github.com/ZhuYanTech/scimate-desktop/releases/download/v0.1.0/scimate-desktop-darwin-arm64.dmg) · [应用 ZIP](https://github.com/ZhuYanTech/scimate-desktop/releases/download/v0.1.0/scimate-desktop-darwin-arm64.zip) | 从 DMG 拖入「应用程序」后双击。 |
| macOS Intel | [DMG](https://github.com/ZhuYanTech/scimate-desktop/releases/download/v0.1.0/scimate-desktop-darwin-x64.dmg) · [应用 ZIP](https://github.com/ZhuYanTech/scimate-desktop/releases/download/v0.1.0/scimate-desktop-darwin-x64.zip) | 在「关于本机」确认 Intel 处理器后选此版本。 |
| Windows x64 | [EXE](https://github.com/ZhuYanTech/scimate-desktop/releases/download/v0.1.0/scimate-desktop-win32-x64.exe) | 运行安装器，安装后从开始菜单打开。 |
| Linux x86-64 | [AppImage](https://github.com/ZhuYanTech/scimate-desktop/releases/download/v0.1.0/scimate-desktop-linux-x86_64.AppImage) | 赋予执行权限，再从下载目录运行。 |

下载后用 [SHA256SUMS](https://github.com/ZhuYanTech/scimate-desktop/releases/download/v0.1.0/SHA256SUMS) 核对同名文件。两种 Mac 包均使用 ad hoc 签名，未经 Apple 公证。Windows 安装器无 Authenticode 签名。首次安装遇到系统验证提示时，见[按平台安装与启动](../../docs/installation.md)。本版尚未启用公开自动更新通道。

## 独立服务

在 macOS 或 Linux 下载[服务源码包](https://github.com/ZhuYanTech/scimate-desktop/releases/download/v0.1.0/scimate-0.1.0-source.tar.gz) 并校验。准备好 Git、Node.js 24+ 和 npm，在解压目录依次运行 `npm run setup`、`npm run build`、`npm start`。从服务机 `app/.data/首次设置.md` 中的一次性链接认领管理员，以后从 `http://localhost:7465` 进入。根脚本使用锁定的 Node 24.22.3 和 pnpm 11.18.0。服务更新由部署者执行。

## 本版已验证的范围

- 桌面含科研项目包和十一个系统应用包。项目所有者按项目启用科研应用，并单独授权 Agent。已核验的旧版科研项目 1.1.3、1.1.4 可迁移，保留记录、修订与旧链接，迁移前保存恢复快照。
- 四个桌面目标在同一源码上完成安装，以相同配置各打开两次。隔离 npm 源中还演练了 0.1.0 → 0.1.1，重启后读回原项目和安装标识。0.1.1 为演练版本。该测试没有覆盖真实用户机器上的 Gatekeeper 或 SmartScreen 提示。[四架构历史验收](https://github.com/ZhuYanTech/scimate-desktop/actions/runs/47514495589) · [验证记录](VERIFICATION.md)
- SciMate 产品版本 **0.1.0**，Penguin Harness 兼容基线 **0.2.21**。本版资产对应[固定源码提交](https://github.com/ZhuYanTech/scimate-desktop/tree/651d82641e5480624f03e9d45efb088826f8250d)。[完整 Release](https://github.com/ZhuYanTech/scimate-desktop/releases/tag/v0.1.0)
