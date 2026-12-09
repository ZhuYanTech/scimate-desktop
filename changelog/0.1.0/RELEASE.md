# SciMate 0.1.0 首发候选

SciMate 将个人和组织工作空间放在同一个工作台。个人可以从桌面应用直接开始，也可以自己部署网页服务。团队可以在组织中创建项目，指定哪些智能体和应用可在各项目使用。

**当前开放候选验收。** 桌面候选使用测试构建，正式签名、公证和公开更新通道仍待完成。需要立即部署服务的用户可以从已验收的提交构建。[候选源码](https://github.com/ZhuYanTech/scimate-desktop/tree/651d82641e5480624f03e9d45efb088826f8250d) · [正式发行列表](https://github.com/ZhuYanTech/scimate-desktop/releases)

## 本版变化

- 首次打开桌面应用时，可选择个人或组织空间、填写工作台资料并预览主题。网页服务的部署者通过本机首次设置文件认领管理员账户。再次登录可以继续使用原来的项目。
- 在「插件·应用」查看包的版本、原供应方和发行方。标准桌面候选随附一个科研项目包与十一个系统应用包。管理员审核收录后，项目所有者可以进一步授权给项目及其智能体。
- 科研项目应用 `research-pm` 可接续经核验的旧包 1.1.3 和 1.1.4。迁移保留记录、修订和旧链接，并生成恢复快照。获授权的智能体可以起草科研待办，用户确认后才写入记录。
- 四个桌面目标均在同一提交完成安装并以相同配置打开两次。另用隔离 npm 源从测试版 0.1.0 更新到 0.1.1，重启后读回原项目和安装标识。0.1.1 仅用于这次演练。服务器更新由部署者执行。[四架构验收运行](https://github.com/ZhuYanTech/scimate-desktop/actions/runs/47514495589)

## 桌面试用

打开表中候选构建页面，登录 GitHub，在 Artifacts 下选择表中对应名称，下载外层 ZIP 后解压。以下均为临时下载入口，工件于 **2026-12-12 11:34–11:39 UTC** 陆续到期。

| 机器 | 安装方式 | 候选签名状态 | 工件 |
| --- | --- | --- | --- |
| Mac，Apple Silicon | 打开 DMG，复制应用至单独的测试位置；另附同架构应用 ZIP | 应用使用 ad hoc 签名，未做正式 Apple 公证 | [candidate-darwin-arm64](https://github.com/ZhuYanTech/scimate-desktop/actions/runs/47514495589) |
| Mac，Intel | 同上，选择 x64 | 应用使用 ad hoc 签名，未做正式 Apple 公证 | [candidate-darwin-x64](https://github.com/ZhuYanTech/scimate-desktop/actions/runs/47514495589) |
| Windows x64 | 运行解压得到的 NSIS `.exe` | 标准安装器未签 Authenticode；更新演练另用临时证书 | [candidate-win32-x64](https://github.com/ZhuYanTech/scimate-desktop/actions/runs/47514495589) |
| Linux x86-64 | 给解压得到的 `.AppImage` 添加执行权限并运行 | 候选包按 SHA-256 校验 | [candidate-linux-x86_64](https://github.com/ZhuYanTech/scimate-desktop/actions/runs/47514495589) |

从本地审阅包取得文件后，在 `assets/` 中运行 `shasum -a 256 -c ../SHA256SUMS`（Linux 也可用 `sha256sum -c ../SHA256SUMS`）。Windows 可用 `Get-FileHash -Algorithm SHA256` 对照清单。Actions 页面上的 SHA-256 对应外层 ZIP；安装器的散列见随草稿提供的 `SHA256SUMS`。

## 独立网页服务

获取本地审阅包里的 `scimate-0.1.0-source.tar.gz`，或下载下方固定提交的源码。解压并进入含根 `package.json` 的目录。需要 Node/npm、Git 和网络。根脚本使用锁定的 Node 24.22.3 与 pnpm 11.18.0 安装和构建。[固定提交的源码压缩包](https://github.com/ZhuYanTech/scimate-desktop/archive/651d82641e5480624f03e9d45efb088826f8250d.tar.gz)

```sh
npm run setup
npm run build
npm start
```

在部署机器打开 `http://localhost:7465`，通过 `app/.data/首次设置.md` 完成管理员认领。网关及内部服务默认仅监听回环地址。macOS 也可以双击源码根目录的 `启动 SciMate.command`。服务源码包需构建后运行；本版未提供独立的预编译服务包、Docker 镜像或 npm 服务安装包。GitHub 自动生成的源码归档有自己的目录前缀和压缩字节，按固定提交识别。本地 `SHA256SUMS` 对应审阅包中同名的文件。

SciMate 产品版本为 **0.1.0**，PenguinHarness **0.2.21** 是上游兼容基线。正式发布时，将在同一版本的 GitHub Release 上提供签名安装包、签名更新清单及校验文件。

[产品 README](https://github.com/ZhuYanTech/scimate-desktop) · [候选源码与版本记录](https://github.com/ZhuYanTech/scimate-desktop/blob/651d82641e5480624f03e9d45efb088826f8250d/docs/release-0.1.0.md)
