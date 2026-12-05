# Zhuyan SciMate 开发指引

本文件适用于整个仓库。SciMate 在 PenguinHarness 上提供个人与组织工作空间；用户从同一个网页入口进入，两类空间分别持有项目、智能体、应用和会话。日常开发从仓库根目录执行命令。

## 先找到负责该行为的代码

| 要改的行为 | 从这里开始 |
| --- | --- |
| 侧栏、账号区和设置齿轮 | `source/packages/web/src/web-app/sidebar/`。展开栏与折叠栏分别渲染，改完两处都要点一次。 |
| 工作空间切换、组织页面、项目授权界面 | `source/library/organization/src/web/company/`。`company-state.tsx` 管模式和偏好，`company-resources.ts` 管资源页面上下文。 |
| 页面路由和当前项目 | `source/packages/web/src/web-app/router.tsx`、`source/packages/web/src/state/project.tsx`。同时检查菜单跳转、直接输入 URL 和刷新。 |
| 中英文文案 | `source/packages/web/src/lib/strings.ts`、`strings-en.ts`，同步更新键和参数。 |
| 组织与项目归属、资源授权 | `app/gateway/organizations.mjs`、`app/gateway/company-assets.mjs`。授权必须在服务端生效，包括实际运行资源的请求。 |
| 首次设置 | `app/gateway/onboarding.mjs` 保存引导状态，`source/library/organization/src/web/company/onboarding.ts` 渲染分步表单。 |
| 服务启动、免密码认领、HTTP 与 WebSocket 转发 | `app/gateway/server.mjs`、`app/gateway/native-web.mjs`。后者在开发模式启动 `source/packages/server/src/index.ts` 的源码监视进程，生产模式启动本仓库 `source/packages/cli/dist/penguin.js server`，加载 workspace 后端构建产物并保留重启监督。 |

根目录开发链路包含前端、网关和原生后端。开发后端通过服务器 tsconfig 直接读取服务器及领域库源码并监视重启；CLI、core、插件等构建依赖修改后重新运行根 `dev`。生产修改必须重新运行根 `build`，仅重新构建 Web 不会更新后端产物。

服务与桌面共用 `app/gateway/routes.mjs` 和 `app/gateway/native-client.mjs`。服务进程的监督、首次认领文件和源码监视在 `app/gateway/native-web.mjs`。桌面通过 `app/desktop/embedded.mjs` 在 Electron 的原生后端进程内挂载网关，`source/packages/desktop` 保留窗口、一次性登录、原生消息通道和退出处理。根命令的脚本位于 `scripts/`，旧发行版前端只在 `penguin-compat/` 维护。

## 从干净副本开始

使用 npm 和 pnpm。`source/package.json` 声明 Node ≥24、pnpm 11.18.0。`npm run setup` 安装项目锁定的 Node 和 pnpm，安装无桌面依赖闭包并构建本仓库后端与 CLI；后续脚本优先使用本地工具。默认链路不安装或运行发布版后端。保留 `penguin-local/package-lock.json` 和 `source/pnpm-lock.yaml`。

```sh
npm run setup
npm run dev
```

默认打开 `http://localhost:7465`，内部原生服务使用 `17465`。macOS 也可以双击根目录的 `启动 SciMate.command`，缺少依赖或产物时先安装、构建，再生产启动。开发模式通过 Vite 提供 React 页面，API 经过 SciMate 网关。前端修改可在浏览器检查热更新；修改 `app/gateway/*.mjs` 后重启服务。

| 目的 | 根目录命令 | 构建来源 |
| --- | --- | --- |
| 开发当前产品 | `npm run dev` | `source/packages/web`，与定制网关同端口 |
| 验证生产构建 | `npm run build`，成功后 `npm start` | 本仓库后端、CLI、领域库、插件及 `source/packages/web/dist/` |
| 复现已有兼容前端 | `npm run setup:compat`、`npm run build:compat`，成功后 `npm run start:compat`（仍运行本仓库后端） | `penguin-compat/build-company-web.mjs` 对锁定的上游发行包应用补丁，输出到 `app/.data/company-web-dist/` |

日常功能以源码实现为准。只有任务涉及兼容发行版时，才同步它的补丁并单独验收。在 `source/` 内直接运行上游 `pnpm dev` 会走另一套启动流程，不能单独证明 SciMate 的授权、代理或引导正常。

## 桌面交付

运行 `npm run desktop:pack` 在临时副本中构建，`npm run desktop` 打开 `artifacts/desktop/Zhuyan SciMate.app`。复验时将包移至独立路径，并通过 `SCIMATE_DESKTOP_DIR` 指定临时桌面配置；核对原生窗口登录、组织内项目持久化、退出后的两个端口及数据锁。包应独立于源码树、服务版和已安装的 PenguinHarness。服务版首次设置文件默认位于 `app/.data/首次设置.md`；桌面默认数据位于 `~/Library/Application Support/Zhuyan SciMate/data/`。

## 产品回归检查

按改动选对应场景，在真实浏览器验证。涉及读写时，同时核对请求的项目 ID 和服务端回读结果。

- **模式与数据归属**：分别测试仅个人、仅组织、两者都启用。切换后新建项目，再刷新；检查个人项目没有组织归属，组织项目仍属于选中的组织。分别写入可辨识的智能体或应用布局，确认两侧只显示自己的数据。
- **组织项目授权**：分别从组织和子项目打开智能体或应用。授权后验证能使用；撤权后同时验证列表与运行入口。直接链接也要落到正确的项目上下文。
- **引导与导航**：用空数据目录验证免密码认领和分步填写。改侧栏时检查个人、组织两种模式及展开、折叠两种状态；全局设置齿轮在展开栏的账号行右侧，折叠时位于头像上方。新增界面文案检查中英文往返切换。

## 保持源码交付干净

安装、构建和浏览器验收均在独立工作副本进行。需要同时启动第二个实例时，给它独立数据目录和两个空闲端口。例如，在验收副本执行：

```sh
TEAM_DATA_DIR="$(mktemp -d)" TEAM_PORT=7495 TEAM_NATIVE_PORT=17495 npm run dev
```

默认运行数据在 `app/.data/`。`TEAM_DATA_DIR` 只改变运行数据位置；依赖、源码构建产物和兼容构建产物仍会写入工作副本。交付前检查 `git status --short --ignored`，仅提交源文件、必要资源和配置。不要提交 `node_modules/`、`dist/`、数据库、首次设置链接、令牌、用户工作区或验收截图。保留已有用户数据，验收优先新建临时实例。

## 当前验收基线

截至 2026-12-03，已在带空格的独立副本完成根 `setup/dev/build/start`，并验证 macOS 启动脚本与兼容前端入口。运行环境使用空 HOME、锁定的本地 Node/pnpm、无全局 Penguin CLI 的 PATH；默认运行时验收时已移走兼容发布包目录。开发网关 7495／原生 17495 完成首次认领、密码设置、组织引导、建项目、刷新和密码重登；临时源码探针的模块路径与两次变化的 PID 确认监视重启生效，探针已还原。生产在相同端口读回这些数据，并通过网关触发监督重启后再次读回；另用 7496／17496 与空数据完成生产冷启动、登录、组织建项目和重启读回。实际加载的 pnpm workspace 后端产物与本仓库构建文件哈希一致。HTTP 未登录返回 401；网关 API WebSocket 的认证请求返回 200，组织项目端点返回 421；95 项相关现有测试通过。macOS 临时目录别名已由入口归一为真实路径，组织工作区的目录保护保留。验收实例均已停止，主工作区未留下依赖或运行数据。尚未执行全仓测试、外部模型与远程机器集成验收；首次构建仍需网络下载上游内容，详见 `README.md`。
