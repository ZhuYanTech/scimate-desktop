# 应用中心的来源与项目应用接入

本指南适用于 SciMate 0.1.0 首发候选。宿主提供十一项系统应用，独立科研项目应用为 `research-pm@0.1.0`。当前项目、登录角色及已启用资源决定应用中心列表。

## 市场与权限

从侧栏进入「插件·应用」，应用和插件各有标签。切换「应用」标签后默认看到「发现应用」。「已启用」只显示当前可打开的应用；搜索按名称、标识、用途或来源对象匹配。卡片底部提供操作，点封面可查看来源、版本与生效范围。原有拖拽、分组和工作台设置可从「快捷布局」进入，「用 AI 创建」继续调用宿主的工作台创建流程。

| 对象 | 谁可以管理 | 生效范围 |
| --- | --- | --- |
| 模型库、插件市场、机器管理、成本中心 | 宿主管理员 | 本宿主的页面及专属管理操作；机器管理仅管理员可打开。 |
| 任务管理器、命令行终端、浏览器 | 宿主管理员 | 本宿主的任务管理，以及项目级资源目录。会话自己的终端和浏览器仍按会话权限运行。 |
| 预置的 AI PPT、图像工作室、自进化工作台、客服工作台 | 宿主管理员 | 本宿主默认智能体或客服智能体的指定工作台，包括独立页面与业务接口。其他智能体自己建立的同名工作台按各自来源管理。 |
| 项目应用 ZIP | 宿主管理员导入、确认升级和导出 | 宿主收录版本。拥有项目并不授予包管理权限。 |
| 已收录的第三方应用 | 当前项目所有者安装、启停或卸载 | 仅选中项目。成员能打开已获授权的应用；停用或卸载保留科研数据。 |

十一项历史入口及其稳定标识在 `source/packages/server/src/workbenches/shipped-apps.json`。系统开关由网关原生登录身份认证，SQLite 保存停用项。已部署项目默认启用，恢复后直接读回原记录。应用中心一直可进入。模型执行、用量采集、机器连接和会话工具按原职责继续工作。原生智能体工作台通过清单声明展示位置，用户的快捷布局与应用启停分别保存。

### 系统应用发行包

`scimate-apps/apps/` 含独立的 `@zhuyan-tech/scimate-app-*` 发行包。部署者可以在启动或桌面打包时设置 `SCIMATE_SYSTEM_APP_CATALOG`。该目录放入 `npm run build:system` 生成的 `.tgz` 和对应 `<id>-<version>.json`。桌面把校验通过的包保存在 `dist/system-app-catalog`。

`GET /api/system-apps` 继续返回 `disabled`，同时返回 `apps`。每个条目含稳定 `id`、应用入口、`provider: "penguin"`、`kind`、`installed`、`enabled` 和 `version`。`version: null` 表示宿主启动时的恢复实现。管理员还可看到 `candidates`。选择安装或升级时调用 `PUT /api/system-apps/:id/package`，请求发送 `{version,current,integrity}`，首次安装时 `current` 为 `null`。启用和停用继续调用 `PUT` 和 `DELETE /api/system-apps/:id/enabled`。

宿主匹配应用 ID、档案、已确认的版本和 SHA-512、内层清单和载荷散列。页面模块只允许受信系统应用使用，项目应用 ZIP 继续在原有隔离环境运行。默认导航、角色和原生业务接口由宿主保留。工作台在原智能体槽位应用受信源文件，保留应用与智能体数据、用户隐藏状态以及历史工作台路径。发现源代码被本地改写时保留改写并记录该槽位的冲突。插件适配保留 `/plugins` 和旧参数，选中安装后转向 `/apps?tab=plugins`。

计划发行目录为 `https://zhuyantech.github.io/scimate-apps/catalog/v1/catalog.json`，结构为 `schemaVersion: 1`、`apps` 和 `systemApps`。新实例的项目应用以该目录为默认；系统应用的远程发行由 `SCIMATE_ENABLE_OFFICIAL_SYSTEM_APPS=1` 开启。宿主在详情中分别显示已核验的原供应方和发行方。部署时指定本地包目录可以供应包内容，其条目不带正式发行来源证明。已保存的自定义项目应用目录可在设置中切换。

## 既有入口及生命周期

| 来源 | 声明、注册与范围 | 能执行的操作 |
| --- | --- | --- |
| 宿主页面 | 模型与用量分别由 `source/library/model/src/web/models/module.ts` 和 `source/library/observability/src/web/usage/module.ts` 贡献页面。浏览器启动时组装各模块，`source/packages/web/src/lib/system-apps.ts` 按发行状态和角色列出，机器管理仅管理员可见。 | 打开页面、编排快捷方式。构建内的页面没有可删除的项目安装记录。 |
| 会话工具目录 | `source/packages/web/src/lib/session-workbenches.ts:20` 允许终端、浏览器的面板向项目应用中心提供入口，`lib/system-apps.ts:120` 从已注册面板组装。 | 打开授权会话的资源目录。目录本身没有独立安装操作。 |
| 智能体工作台 | 网关回读 `GET /api/projects/default_project/app-center`，默认智能体有 slides、images、benchmark，客服智能体有 support。`penguin.appCenter` 由各插件工作台清单声明。系统入口与历史标识见 `source/packages/server/src/workbenches/shipped-apps.json`，项目服务见同目录的 `routes.ts`。前端读取当前项目及管理员可见机器，见 `source/library/workbench/src/web/app-center/use-app-center.ts`。 | 工作台来源可为智能体自行创建、导入归档或安装插件。PATCH 工作台的 `app-center` 只更新清单显示开关。拖拽写入个人的项目布局 `ui_prefs.appCenterLayouts`。真正移除智能体插件会删除其工作台和数据，见 `source/packages/server/src/http/routes/plugins.ts:309`。 |
| 原生插件库与服务器模块 | `source/packages/cli/src/commands/plugin.ts:4` 定义 `penguin plugin list/install/link/remove`。管理 API 在 `source/packages/server/src/http/routes/plugins-installed.ts:788`，支持包名、支持的远程来源、本地链接和归档。服务器前缀 `<root>/plugins/node_modules` 及其 `package.json` 持久化包，见 `source/library/plugin/src/prefix-place.ts`。库插件可以只提供技能、钩子、工具或工作台；安装到智能体走 `http/routes/plugins.ts:255`，项目成员可安装，项目所有者可移除。 | 包在实例上可用、资源装入智能体、服务器模块启用是三件事。模块由项目配置中的共享表／机器表选出，服务启动或重组时校验生成的接口表并导入代码，见 `plugin/loader.ts:538`。可选内置模块有预装记录，见 `services/preinstall-once.ts:7`。内置且显式预装并声明系统应用的模块受保护，停止或从生效配置移除会返回 409，见 `source/library/plugin/src/system-app-modules.ts`。服务器还可以贡献已有渲染器或框架页面，见 `source/packages/web/src/web-app/page-table.ts:65`。 |
| 组织授权工作台 | `app/gateway/company-assets.mjs:108` 核对组织宿主所有者，`:181` 从组织发布到子项目，`:335` 和 `:350` 同时限制列表及运行接口。 | 子项目使用已授权副本。撤销授权关闭入口，部署信息和授权分别保存在网关数据库。 |

在独立实例为临时智能体安装随产品分发的 use-bento-slides，服务返回 201，应用中心出现 slides。隐藏后从列表消失，工作台详情仍在；恢复后重现，移除插件后再次消失。另以本地制作的纯技能 ZIP 经过原生插件归档端点操作，成员得到 403，管理员得到 201，前缀出现该包。安装到临时智能体、移除智能体副本、移除服务器包后，前缀目录也消失。原生插件支持加载服务器代码；本次外部包试验只用了数据型技能。

## 从应用中心分发项目应用

服务版和桌面版共用项目应用运行时。宿主可以在启动时读取部署者指定的本地发行目录，管理员也可以手动导入。科研项目 0.1.0 的源码与构建位于独立仓 `scimate-apps/apps/research-pm`。旧宿主源树的 `extensions/research-workspace/` 是 1.1.2 历史样本。

```sh
npm --prefix /path/to/scimate-apps/apps/research-pm ci --ignore-scripts
npm --prefix /path/to/scimate-apps/apps/research-pm run build
SCIMATE_APP_CATALOG=/path/to/scimate-apps/apps/research-pm/dist npm start
```

发行目录包含 `catalog.json`、ZIP 和可选的方形图标与预览图。一个目录可以直接提供一个条目，也可以为每个条目建一个子目录。网关核对 ZIP 散列、包声明、运行接口与发行元数据。当前版本取自宿主已收录的包，已收录的版本由管理员确认升级。桌面运行 `SCIMATE_APP_CATALOG=/绝对路径/发行目录 npm run desktop:pack` 时将同一批发行文件装入独立资源目录，首次运行即可发现。

宿主管理员可先在「设置 → 插件源」刷新应用目录，再从应用中心审核收录或更新待处理的应用。已收录版本的更新影响该宿主所有已安装的项目，并保留项目数据和启停状态。使用离线包时，管理员在「应用中心 → 宿主应用包」导入 ZIP，也可导出当前版本。导入授予应用在启用项目内读取项目名称、成员与请求者身份、读写自身记录的能力。管理员应核实包的来源。文件散列用于发现损坏，无法认证作者身份。

项目所有者在项目选择器选中目标项目，在科研项目卡片选择「安装并启用」。已安装项目可直接停用或恢复，通过卡片详情卸载。停用保留安装关系，卸载移除安装关系，两者均保留业务数据。授权成员可打开本项目已启用的应用。应用中心、深链接、页面文件与每次业务请求均依据原生项目成员身份和当前状态判断。

### 包与版本

项目包沿用原生插件的 ZIP 布局，与原生插件共用 `source/packages/server/src/services/package-files.ts` 的解包大小限制、目录和路径检查。项目应用的作用域与智能体工作台不同。其导入流程不会触发 npm 安装、启动脚本或执行原生服务器模块。原生插件市场和智能体工作台仍使用原有入口。

版本 1 的包包含四个文件，可置于 ZIP 根目录或唯一顶层目录。

| 文件 | 用途 |
| --- | --- |
| `package.json` | 包名作为稳定的应用 ID。版本为三段非负整数。`scimate` 声明运行接口版本、双语标题、存储文件与表名，列出其余三个文件的 SHA-256。科研构建脚本生成完整清单。 |
| `frontend.js`、`frontend.css` | 单文件脚本及样式，包含应用的渲染代码。隔离页面通过消息通道请求本项目该应用的 API。 |
| `backend.js` | 在 QuickJS 的 WebAssembly 环境中同步执行 `handle(input)`。入参含本次请求、所属项目、成员、用户 ID 和上次状态；返回 HTTP 状态、响应数据及可选的新状态。 |

导入先校验清单、文件集与散列、前端语法、后端载入和模拟空项目的根读取。通过后用单条 SQLite 写入切换版本。重复导入相同 ZIP 返回当前版本；同版本不同内容、降级、存储声明变更及接口版本不兼容都会拒绝。更新更高版本须由管理员确认当前版本，正在处理业务时可稍后重试。应用包表保存原始 ZIP；导出只读取此列，不访问项目目录。

### 网关与数据

- `GET/POST /api/project-app-packages` 列出或导入宿主包，`GET /api/project-app-packages/:appId` 下载已导入的 ZIP。均使用原生会话检查管理员身份。
- `GET /api/projects/:projectId/bundled-apps` 返回包版本及 available、installed、enabled 三个状态。单项 PUT 安装，DELETE 卸载。单项后加 `/enabled`，PUT 启用已有安装，DELETE 停用。单项 GET、`/frame` 与 `/api` 仅在成员有权访问且应用已启用时开放；远端转发和 API WebSocket 不提供这些入口。
- `app/gateway/project-app-runtime.mjs` 通过当前用户的原生 RPC 获取项目身份与成员。每次业务调用使用独立解释器上下文，限制执行时间、栈和内存。后端只接收 JSON 数据及随机标识符、链接验证函数。SQLite 事务仅操作该项目及应用目录下声明的状态表。前端在不透明来源的 iframe 中运行，响应头约束脚本、网络和表单导航。父页面通过 MessageChannel 固定请求前缀。
- 宿主缺少与现有安装记录同 ID 的包时，条目显示「缺少应用包」。管理员导入适用包后可恢复。科研包继续使用 `projects/<projectId>/bundled-apps/research-workspace/research.sqlite` 的 `boards` 表，按项目 ID 和创建时间区分项目实例。数据兼容性取决于后续扩展版本维护自己的状态格式。
- 服务运行时从网关加载；桌面使用同一实现并将解释器封入 `dist/gateway.js`。研发源码树中的扩展目录未列入桌面打包输入。

### 科研项目标识迁移

首个新包的 npm 名为 `@zhuyan-tech/scimate-app-research-pm@0.1.0`，运行 ID 为 `research-pm`。宿主只认两个来源版本及其完整 ZIP 散列，分别是公开 1.1.3 和既有工具候选 1.1.4。手动导入先显示旧版本与新版本，确认时沿用 `replace=旧版本`。通过目录迁移时，候选返回 `migrationFrom: {id,version}`，批准请求须原样携带此字段。

切换前保存宿主 SQLite 和各项目科研库的快照。一个宿主事务更新包注册、原项目安装与启停状态以及智能体授权。业务库保留原来的物理目录和记录 ID，旧链接经过相同成员及启用检查。迁移会更新工具绑定代次，旧待审批不能写入。其他包的更新继续遵循原来的版本与存储规则。

备份记录在原生数据根的 `app-migration-backups/research-pm-*` 内。需回退时，停止实例并使用以下命令在新目录重建原生数据，再通过旧候选启动独立恢复实例。

```sh
node scripts/restore-research-app-migration.mjs \
  /path/to/stopped/native-penguin \
  /path/to/stopped/native-penguin/app-migration-backups/research-pm-EXAMPLE \
  /path/to/restore-profile/native-penguin
```

恢复命令核对备份 SQLite、在临时目录完成复制后才交付目标，保留当前实例的数据目录。恢复的科研库和宿主登记回到该次迁移前。宿主其它原生数据仍来自停止时的复制，因此要恢复整台实例至同一时间点，应从迁移前实例的完整备份启动。

### 项目应用工具

`scimate.api=1` 表示项目包运行接口版本。支持工具清单、项目级授权及会话 `#` 选择还取决于宿主能力，本指南以 SciMate 0.1.0 首发候选验收。

`scimate.tools` 是可选字段。每项声明 `name`、`description`、`access`、`input` 和 `output`。`access` 为 `read` 或 `write`，写操作还需声明 `draft` 的结构。参数、草稿和结果均使用封闭对象及有界的字符串、整数、布尔值、数组或子对象。宿主以 `app_<应用 ID>_<工具名>` 注册模型可见名称。省略 `tools` 的包沿用原有页面接口。

声明工具的后端导出全局 `handleTool({ tool, phase, input, state, project, members, userId })`，与页面处理器共用应用状态和业务规则。`authorize` 表明当前成员是否具备该操作的业务权限。`read` 返回查询结果，`prepare` 返回用户将批准的实际字段，`write` 接收已核准的字段并返回结果和新状态。各业务阶段应返回 `status` 和 `data`。如需指向记录，可返回 `records` 数组，元素含 `id` 和 `label`，由宿主生成本项目应用链接。应用前端可从初始消息读取 `recordId`，定位当前项目的记录。

项目所有者可以在智能体设置的「插件」下为该智能体授权或撤销已安装的项目应用，项目成员可查看授权。每个项目、智能体和应用分别保存授权。停用应用会暂停使用，卸载会清除授权。

在原生会话中输入 `#` 可选择本轮使用的应用。应用尚待授权时，发送会展示当前项目、智能体和应用。项目所有者可以授权并继续该条消息，其他成员可联系项目所有者授权。已授权应用仍按当前执行者的项目成员身份和业务权限提供工具。没有显式授权的应用无法在会话中调用。

执行或确认时会重新校验成员、智能体授权、应用启用代次和包版本。写草稿复用会话审批卡片，提出操作的用户通过当前登录会话单独确认后才写入。确认前可以查看实际项目和写入字段。事务同时保存业务状态、核准字段与操作回执。同一确认的重复请求获得同一结果。撤销授权、失去成员权限、停用、卸载和包替换均可使旧调用与待确认写入失效。

使用独立模型来源的验收实例可设置 `SCIMATE_ANONYMOUS_MODELS=off`，关闭匿名模型入口和自动补装。已保存的旧模型与默认模型指向由该实例的模型设置管理。

### 1.0.0 独立包基线

两台隔离生产宿主均从空的包目录启动。在 A 的应用中心导入 1.0.0、为项目启用、创建任务，停用后重新访问页面被拒，页面文件、业务读取和写入均返回 404。重启后保持停用，重新启用读回原任务。由同一页面导出的 ZIP 与构建包逐字节一致；B 通过应用中心导入此文件，启用后记录数为零。

普通项目成员在应用中心仅见打开入口，导入、导出、安装、卸载和启停请求均得到 403。对未授权项目的业务请求返回 404。完整性、接口版本、同版本不同内容、越界路径和后端初始化失败均保留原包及记录。更高版本通过应用中心确认后，存活进程返回新版后端结果。上版示例数据库的只读副本在重新导入后逐字段读回修订 8 的三条记录。

早期 macOS 临时签名包通过本地代码签名检查，并在独立桌面配置中运行。经其内嵌网关导入、创建里程碑、停用、退出重开、启用、导出均通过。验收时 macOS 已锁屏，桌面原生窗口内的交互未验收；上述页面操作在服务版 ego-lite 中执行。
