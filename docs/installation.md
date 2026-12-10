# 安装 SciMate 0.1.0

在自己的电脑上做研究，可以选桌面版。想让课题组从浏览器进入同一台服务机上的项目，可以用独立服务。两种入口使用同一套项目应用与授权机制，各实例独立保存数据。

## 选择桌面安装器

[官网平台选择器](https://zhuyantech.github.io/scimate-desktop/#desktop) 根据浏览器能提供的信息提示适用版本，点击下载才会开始。也可以直接选择下表中的文件。

| 电脑 | 下载 | 安装 |
| --- | --- | --- |
| macOS · Apple Silicon | [Apple Silicon DMG](https://github.com/ZhuYanTech/scimate-desktop/releases/download/v0.1.0/scimate-desktop-darwin-arm64.dmg) | 打开磁盘映像，将应用拖入「应用程序」。 |
| macOS · Intel | [Intel DMG](https://github.com/ZhuYanTech/scimate-desktop/releases/download/v0.1.0/scimate-desktop-darwin-x64.dmg) | 用 Intel 版磁盘映像安装。 |
| Windows · x64 | [Windows EXE](https://github.com/ZhuYanTech/scimate-desktop/releases/download/v0.1.0/scimate-desktop-win32-x64.exe) | 核对文件后运行安装程序。 |
| Linux · x86-64 | [Linux AppImage](https://github.com/ZhuYanTech/scimate-desktop/releases/download/v0.1.0/scimate-desktop-linux-x86_64.AppImage) | 在文件属性中允许执行，或运行 `chmod +x scimate-desktop-linux-x86_64.AppImage` 后打开。 |

Mac 可在苹果菜单 →「关于本机」查看。标有 Apple M 系列芯片选 Apple Silicon，标有 Intel 处理器选 Intel。Windows 在「设置 → 系统 → 系统信息」查看系统类型；Linux 可运行 `uname -m`，对应结果为 `x86_64`。

**首次打开**

- **macOS**：在苹果菜单 →「关于本机」确认芯片。打开对应 DMG，把 Zhuyan SciMate 拖到「应用程序」，再从那里双击。两个架构均使用 ad hoc 签名、未经 Apple 公证。如果 macOS 提示无法验证开发者，先核对官方 Release 来源与 SHA-256。若系统提供此选项，在「系统设置 → 隐私与安全性」找到刚刚被阻止的 Zhuyan SciMate，点「仍要打开」并确认。受管理设备可联系管理员。
- **Windows x64**：核对 EXE 的 SHA-256，运行安装程序。若 SmartScreen 提示无法识别的应用，确认文件来自本版官方 Release；设备策略允许时，点「更多信息 → 仍要运行」。安装完成后从开始菜单打开 **Zhuyan SciMate**。本版安装器未签 Authenticode。
- **Linux x86-64**：在下载目录运行 `chmod +x scimate-desktop-linux-x86_64.AppImage`，再运行 `./scimate-desktop-linux-x86_64.AppImage`。

首次打开桌面窗口，先填写称呼，选择个人或组织空间，按需填写组织资料，确认界面风格后进入项目。以后从相同安装位置打开即可继续。公开自动更新通道尚未启用。

## 核对 SHA-256

下载同一版本的 [SHA256SUMS](https://github.com/ZhuYanTech/scimate-desktop/releases/download/v0.1.0/SHA256SUMS)，在下载目录对实际取得的文件计算 SHA-256，与清单中**同名文件**的一行逐字对照。以下各举一例，服务源码包也按相同方法核对。

```sh
# macOS
shasum -a 256 scimate-desktop-darwin-arm64.dmg
# Linux
sha256sum scimate-desktop-linux-x86_64.AppImage
```

```powershell
Get-FileHash -Algorithm SHA256 .\scimate-desktop-win32-x64.exe
```

只有散列一致才继续安装。清单对应 Release 上传的原始文件，GitHub 自动生成的「Source code」归档使用不同的压缩内容。

## 运行独立服务

准备 macOS 或 Linux、Git、Node.js 24+ 和 npm。下载[独立服务源码包](https://github.com/ZhuYanTech/scimate-desktop/releases/download/v0.1.0/scimate-0.1.0-source.tar.gz)，按上节校验，在下载目录运行下列命令。首次构建需要访问 npm 仓库和 GitHub。

```sh
tar -xzf scimate-0.1.0-source.tar.gz
cd scimate-0.1.0
npm run setup
npm run build
npm start
```

打开服务机 `app/.data/首次设置.md` 中的一次性链接，认领管理员、设置密码、完成引导。之后从 `http://localhost:7465` 进入。数据默认在 `app/.data/`。自定义 `TEAM_DATA_DIR` 时，首次设置文件随数据目录移动。两端口默认仅监听回环；团队远程访问需在网关前配置 HTTPS 反向代理或可信隧道，并限制内部端口 `17465`。服务更新由部署者执行。[运行维护手册](operations.md) · [应用中心使用指南](project-apps.md)
