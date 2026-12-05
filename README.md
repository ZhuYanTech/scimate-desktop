# Zhuyan SciMate

SciMate 通过本机网关提供个人与组织工作空间。默认运行链路只使用本仓库 `source/` 的后端、CLI 和前端，不需要桌面客户端、全局 Penguin CLI 或 npm 发布版后端。

本说明适用于 SciMate 0.1.0 首发候选。PenguinHarness 0.2.21 是宿主兼容基线。科研项目应用随候选使用 `research-pm@0.1.0`，并支持从已核验的旧包 1.1.3 和 1.1.4 迁移。候选和正式发行状态见 [首发版本表](docs/release-0.1.0.md)。

## 目录与入口

| 位置 | 职责 |
| --- | --- |
| `source/` | PenguinHarness v0.2.21 的 pnpm 工作区。上游提交登记在根 package.json 的 penguinUpstreamCommit 字段。网页含 SciMate 的个人和组织界面，`packages/server` 提供原生后端，`packages/desktop` 提供 Electron 窗口、登录和退出生命周期。 |
| `app/gateway/` | SciMate 服务入口 `server.mjs`、共用 HTTP/WebSocket 路由 `routes.mjs` 和原生客户端 `native-client.mjs`。组织、资源授权、引导与模型代理同在此处。 |
| `app/desktop/` | SciMate 桌面接入。`embedded.mjs` 在原生桌面子进程中启动包内后端、挂载同一网关，并把网关端口交给窗口。`electron-builder.cjs` 定义本机应用标识与打包配置。 |
| `scripts/`、`penguin-local/` | 根命令使用的安装、构建和打包脚本，以及锁定的 Node/pnpm 工具。 |
| `penguin-compat/` | 可选的旧前端依赖、锁文件及转换脚本，与源码构建独立。 |
| `app/.data/`、`artifacts/desktop/` | 服务版用户数据和本机桌面构建输出，均由 Git 忽略。 |

## macOS 桌面应用

在项目根目录执行：

```sh
npm run desktop:pack
npm run desktop
```

第一条命令使用工作区源码的临时副本、锁定的依赖和本机架构构建，校验签名后写入 `artifacts/desktop/Zhuyan SciMate.app`。第二条命令直接打开该应用，也可以在 Finder 双击。运行包内已包含 Electron、网页、网关、后端、CLI 和内置插件。首次打包需要网络和两个架构的 Linux PTY 绑定，可从 SciMate CI 下载后通过 `SCIMATE_PTY_DIR` 指定，或用 Docker 从锁定源码构建。这个本机包使用临时签名（ad hoc），需退出后重新打包更新。

桌面标识为 `com.zhuyan.scimate`。窗口和会话默认保存在 `~/Library/Application Support/Zhuyan SciMate/`，组织、项目和数据库位于其 `data/`。首次启动与重开都由桌面壳领取本机会话，首次只需填写工作台资料。网关优先沿用上次端口，内部后端使用系统分配的端口。应用菜单的“退出”会关闭两者。正式桌面版从 SciMate 的 npm 更新通道读取签名清单，用户可以从账户菜单检查、下载并确认重启。独立服务由运维部署更新。详见[发布与更新操作](docs/desktop-release.md)。

验收时可以显式隔离整个桌面配置，包括窗口会话、数据与实例锁：

```sh
open -n --env "SCIMATE_DESKTOP_DIR=$(mktemp -d)" -a "$PWD/artifacts/desktop/Zhuyan SciMate.app"
```

首次引导预览可用 `SCIMATE_DESKTOP_PREVIEW=1 npm run desktop:pack` 构建。双击 `artifacts/desktop/first-run-preview/Zhuyan SciMate.app` 会使用独立的 `~/Library/Application Support/Zhuyan SciMate Onboarding Preview/`。个人空间填写称呼后选择界面风格，组织空间另填组织资料。完成后重开直接进入工作台。

## 网页服务的安装与运行

首次安装需要可用的 Node/npm、Git 和网络。源码要求 Node 24 以上；`setup` 在 `penguin-local/` 安装锁定的 Node 24.22.3 与 pnpm 11.18.0，后续根脚本优先使用它们。

```sh
npm run setup
npm run build
npm start
```

从服务所在机器打开 `http://localhost:7465`。网关默认监听 `127.0.0.1:7465`，原生后端默认监听 `127.0.0.1:17465`。远程部署应为网关另行配置受控入口。首次认领链接保存在 `app/.data/首次设置.md`。设置 `TEAM_DATA_DIR` 时，文件位置为该目录下的 `首次设置.md`。使用该文件完成首次管理员认领、设置密码与工作台引导。macOS 可双击 `启动 SciMate.command`，它在缺少依赖或产物时安装、构建，然后以生产方式启动并打开网页。终端验收可执行 `zsh "启动 SciMate.command" --no-open`，避免自动打开默认浏览器。

忘记服务版管理员密码时，先停止该实例，在项目根目录运行 `npm run admin:reset-password`，再按原方式启动服务。自定义数据目录的实例需为重置和启动命令传入同一个 `TEAM_DATA_DIR` 及原有数据库配置。重置会撤销管理员会话。打开服务数据目录里重新生成的「首次设置.md」认领管理员并设置新密码。

源码开发使用 `npm run dev`。修改生产部署源码后，重新执行 `npm run build` 再启动服务。

`setup` 安装冻结锁文件中的无桌面依赖闭包，并按依赖顺序构建后端、CLI、领域库、内置插件和 Web 所需库；`build` 重新构建这些产物及 Web。首次源码构建还会获取上游基准任务内容和固定校验和的 Git 插件运行文件，需要访问 GitHub；它们是构建内容依赖，不是发布版后端。上游基准内容的首次下载跟随其主分支，尚非逐字节固定的构建输入。

从侧栏进入「插件·应用」。插件与应用各有标签，应用在当前项目范围内展示可用入口。管理员可审阅宿主系统包与项目应用，项目所有者单独授权应用给所在项目及其智能体。卡片详情分别显示已核验的原供应方和发行方，自定义目录可安装经校验的包。科研项目从旧标识升级时保留项目记录和旧链接。见[应用接入与恢复](docs/project-apps.md)。

应用目录默认指向 [SciMate 官方应用目录](https://zhuyantech.github.io/scimate-apps/catalog/v1/catalog.json)，插件目录默认指向 [SciMate 官方插件索引](https://zhuyantech.github.io/scimate-plugins/index/v1/index.json)。发布前生产目录可能尚不可用，宿主仍提供内置功能。默认项目应用 npm 源跟随界面语言，中文使用华为云 npm 镜像，其他语言使用 npm 官方源。管理员可在「设置 → 插件源」管理两种目录，已有自定义设置继续生效。正式发行与候选状态见[版本表](docs/release-0.1.0.md)。

应用源默认使用宿主的 DNS 配置。如果本机 DNS 将公网域名改写为保留地址，可在启动 SciMate 时通过 `SCIMATE_APP_SOURCE_DNS_SERVERS` 为应用源指定可信 DNS 服务器的 IP 地址。多个地址用逗号分隔。宿主仍会校验解析出的公网地址及 HTTPS 证书，该设置只影响应用源。

## 实际运行路径

```text
浏览器 → app/gateway/server.mjs（SciMate 网关，7465）
        ├─ 首次设置、组织、项目归属、资源授权与匿名模型代理
        └─ HTTP / WebSocket → 本仓库原生后端（127.0.0.1:17465）
开发：source/scripts/dev-server.mjs → tsx watch → packages/server/src/index.ts
生产：source/packages/cli/dist/penguin.js server → workspace server/dist/index.js
网关内部认证：source/packages/cli/dist/penguin.js auth token
```

开发时 Web 由同一个网关内的 Vite 提供。后端监视服务器源码及其实际导入的领域库源码，修改后会重启原生进程；首次设置尚未完成时，本机认领文件会随新进程刷新；正在执行的会话或连接可能中断，网页会重连。`app/gateway/*.mjs` 修改后重启根命令；core、插件等已构建依赖修改后重新运行 `npm run dev`。生产使用本仓库构建的 CLI 监督进程加载 workspace 后端产物（pnpm 可能以注入副本加载），保留服务内的重启能力；生产启动只读构建产物，修改源码后须重新 `npm run build`。

网关仍负责 Cookie 名称转换、同源检查、首次认领链接转换、HTTP 与 WebSocket 转发。数据仍在 `app/.data/native-penguin/`，入口会先解析数据目录的真实路径，以支持 macOS 的 `/tmp`、`/var` 别名；没有移动或重置既有数据；组织索引、用户认证、项目文件和引导状态均保留原格式。

## 组织资源版本

管理员每次授权时，网关读取组织内智能体或应用的当前版本。授权后，项目使用上一次成功发布的版本。组织端更新内容后，管理员可撤权再授权，将新版本发布到项目。

智能体更新后，新会话使用新副本。旧副本保留已有数据，旧版本的会话不能继续提交任务。应用在原工作台位置更新源码并保留工作台数据。应用更新中断时，网关先恢复上次发布的源码，再开放运行入口。

## 隔离实例与验收

在独立工作副本安装和构建，使用两个空闲端口与独立数据目录：

```sh
TEAM_DATA_DIR="$(mktemp -d)" TEAM_PORT=7495 TEAM_NATIVE_PORT=17495 npm run dev
# 重启或切换生产时，复用上次 TEAM_DATA_DIR 的实际路径。
TEAM_DATA_DIR=/absolute/path/to/test-data TEAM_PORT=7495 TEAM_NATIVE_PORT=17495 npm start
```

检查网关首次认领、设置密码、分步设置、组织创建项目、刷新和重启读回，并检查 `/api/socket` 登录态与组织端点的 HTTP 限制。日志会输出原生后端源码／产物入口路径，不输出首次认领凭据。独立实例不可共用数据目录或端口。

## 可选兼容前端

旧发行版前端补丁仅供回退复现，与默认安装隔离：

```sh
npm run setup:compat
npm run build:compat
npm run start:compat
```

只有 `setup:compat` 才在 `penguin-compat/` 下载锁定的发布包供前端补丁读取；`start:compat` 仍使用本仓库构建的后端，前端路径改为 `app/.data/company-web-dist/`。兼容构建按原文件指纹检查，不匹配即失败。默认 `setup/dev/build/start` 不访问此目录。

## 首发候选验收

本地集成基线 `833127f` 和同树公开快照 `935033f` 已验证。干净副本依次执行根目录安装、构建及生产冷启动，读回网页 200、匿名接口 401 和首次认领文件。隔离服务中验证过项目应用迁移、恢复和跨项目授权。 [四架构安装器流水线](https://github.com/ZhuYanTech/scimate-desktop/actions/runs/47502941225)

四架构安装器均完成隔离安装及同一配置下的本地替换。Apple Silicon 另有独立签名测试环境的真实 npm 更新引擎验收。带审核应用的标准候选 `02fa755` 已构建四架构安装器并在干净的隔离配置中启动。真正通过隔离 npm 下载与重启的验收按各次源码和平台列出。 [首发版本表与逐平台边界](docs/release-0.1.0.md)
