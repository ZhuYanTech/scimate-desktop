# SciMate 插件托管首发验收

宿主从共同基线 `f758753` 分出 `scimate-0.1.0-plugins`。公开仓只包含经审计的插件和目录工具，独立候选分支为 `candidate/plugin-hosting`。代码源、候选归档与正式发行各自有独立的回读证据。

## 源码与许可

| 用途 | 上游源码提交 | 本次范围 |
| --- | --- | --- |
| 索引、校验、目录构建 | [penguin-harness-plugins `0cf394a`](https://github.com/Prism-Shadow/penguin-harness-plugins/tree/0cf394a38cf6de48c206795ae31b97acb4415fe3) | 核对 Apache-2.0，保留许可证、上游链接及适配声明。原目录清单只用于核对，公开默认目录由准入清单生成。 |
| A2UI、技能移植、Firecrawl | [penguin-harness-apps `f46a522`](https://github.com/Prism-Shadow/penguin-harness-apps/tree/f46a522d46aae3d5439491eddcbed8ec174b7595) | 从与宿主旧依赖相同的源码重打包，保留回执所用的短标识及原作者。 |
| 持续学习 | [penguin-harness-apps `ae2957b`](https://github.com/Prism-Shadow/penguin-harness-apps/tree/ae2957bae8b95a077331436e293c05c3a1cfc446) | 保留钩子标识与日期版本。 |
| Reading Desk | [penguin-harness-apps `927dc33`](https://github.com/Prism-Shadow/penguin-harness-apps/tree/927dc331d47258658c31272d5a02d898059e0d19) | 用本地源码替换 Web 回归依赖，并进入首批可发现的插件。 |
| 默认自进化工具包 | [penguin-harness-rsi-platform `d7fcfd0`](https://github.com/Prism-Shadow/penguin-harness-rsi-platform/tree/d7fcfd0c2d8abe49ae7662aa5639e05057e75e37) | 保留技能标识；宿主构建使用仓内 SDK。 |
| 自进化工作台 | [penguin-harness-rsi-platform `e7f50c2`](https://github.com/Prism-Shadow/penguin-harness-rsi-platform/tree/e7f50c2197da0d3d1581df98c36a883bcf9d551d) | 保留工作台和技能标识，捆绑的基准限于原仓自带示例。保留解析器、界面库和数学排版依赖的许可。 |

七个包使用 `@zhuyan-tech/<id>@0.1.0`。每包有 `LICENSE`、`NOTICE` 和原作者信息。这七个来源已核验为 Penguin，目录使用 `provider: penguin`。独立字段 `publisher: ZhuYanTech` 声明由 ZhuYanTech 维护、托管和发行。市场未引入上游社区的第三方分发地址和假定的安装量。单个社区清单仅作为上游许可校验的测试夹具，索引生成程序不读取它。推送前核对了仓库所有权、提交文件、源码出处和示例数据，并扫描了凭据格式、个人路径和运行数据文件。

## 宿主接口

- 默认源为 `https://zhuyantech.github.io/scimate-plugins/index/v1/index.json` 及同目录 `market.json`。已有设置中精确命中的旧默认索引地址在读取时映射到新地址，自定义地址及空列表的原有语义继续保留。索引、市场和发行通道的网络读取会拒绝旧发布地址。
- `GET /api/plugins` 的 `PluginItem` 和 `GET /api/plugins/registry` 的 `PluginIndexEntry` 均提供可选的 `provider`、`publisher`、`upstreamAuthors` 和 `legacyNames`。原供应方枚举是 `penguin` 和 `zhuyantech`。发行方是独立字符串。原 `author`、`authors`、`license` 和包名字段继续可读。卡片的来源来自 `provider`。安装的散列校验按获准包名与索引通道执行。
- 既有技能、钩子和工作台的短 ID 保留。库查询支持再发行包的旧完整包名和新完整包名。现有回执与业务数据无需迁移。宿主原仓带有代码级接口的其他内置插件仍由宿主源码构建，沿用既有包名和接口标识。
- 首批包名走配置的索引通道，安装前验证归档 SHA-512。允许的既有第三方自定义来源仍可使用原有安装入口。浏览器扩展 ZIP 随 SciMate 从仓内源码构建，由同一宿主提供。

## 已验证

- 公开候选提交 `e409f185f092533d66932616cb2353fccfb5e8e1` 的 Linux 构建通过。99 项索引工具测试通过，七个 npm 包在同一构建环境重复打包逐字节相等。演练匿名回读七个准确版本及归档，篡改归档的对照无法生成索引。下载 Actions 工件后，又逐项核对 `packs/one/manifest.json`、压缩包与 `site/index/v1/index.json` 的 SHA-512 一致。[Actions 演练与工件](https://github.com/ZhuYanTech/scimate-plugins/actions/runs/47498733628)
- 宿主在带空格的隔离源码副本通过锁定依赖安装、根 `npm run build` 和 `npm start`。构建使用已校验的 Git 运行时缓存，无需从 Penguin 发行站取得插件归档。插件索引、市场、发行通道和自进化格式契约的四个现有测试文件合计 149 项通过。
- 使用 Ego Lite 完成首次认领和个人工作区引导，再打开插件页。网关 7497、后端 17497，数据另存。验收拦截旧 Penguin 发行请求，把尚未发布的 SciMate Pages 地址定向到回环演练服务。宿主读取到正确的默认索引和市场，显示七个候选。未观察到旧发行地址的网络请求。尝试通过安装入口直接使用旧发行 URL 时返回 400。
- 在同一真实宿主通过项目安装接口安装 Reading Desk `0.1.0`，回读为可更新，通过同一校验通道升级到隔离用 `0.1.1` 后提示清除，安装目录也记录 `0.1.1`。不匹配索引散列的 `0.1.2` 尝试返回 400，回读仍为 `0.1.1`。通过插件页装入 General Agent，刷新后仍显示已安装，阅读工作台文档返回 200。
- 在隔离宿主保存旧默认索引与一条自定义索引，回读保留两条原始设置，目录同时列出新发布源和自定义条目。自进化工作台的短 ID、旧包名与新包名均返回相同的 50 项库文件；工作台 ID 及日期版本仍为 `benchmark`、`2026.11.29.1`。新浏览器扩展 ZIP 从宿主返回 200，归档内含清单和许可证。

本次的真实宿主验收覆盖服务端和 Web。已有业务数据样本、安装版桌面窗口及远程机器未实测。上游独立站点和组件展厅的演示依赖不随根 SciMate 运行链构建，也未作为首发源移入本目录。

## 来源字段复核

宿主接口修正提交为 `94fe207`。内置条目与直接来自 SciMate 固定 Pages 索引端点的目录可声明供应方。自定义索引、镜像或跨来源跳转只保留普通作者、许可证与原安装能力。旧热切换缓存重新读取来源。现有本地库没有可信来源凭证的条目继续显示来源未知，即使包名和作者与审核清单相同。

在隔离宿主完成生产构建和 153 项定向测试。通过 Ego Lite 使用首次认领会话读取实际接口，七个目录条目及内置自进化工作台返回 `provider: penguin` 和 `publisher: ZhuYanTech`。Reading Desk `0.1.0` 通过归档散列校验安装。以同名自定义目录再读，供应方及发行方字段已移除，原作者与 MIT 许可仍可读。界面组已收到字段定义和提交，合并后的来源标签渲染由界面组验收。

公开候选 `aafcb5e` 的 GitHub Linux 构建与演练通过。下载工件后读取实际生成的两个 JSON，索引的七条记录均包含 Penguin 来源、ZhuYanTech 发行方及原作者，市场的 `publisher` 与选中包名和索引一致。逐包重算 SHA-512 与索引、候选清单及上一轮候选散列一致。演练的下载使用回环镜像，发布工作流校验生产 npm 的准确版本地址。[本轮 GitHub 演练与工件](https://github.com/ZhuYanTech/scimate-plugins/actions/runs/47499779238)

## 候选与正式权限

[公共候选分支](https://github.com/ZhuYanTech/scimate-plugins/tree/candidate/plugin-hosting) 可以回读与候选工件对应的源码。正式工作流从受保护发布标签启动，通过 npm 受信任发布者认证。发布审批后匿名回读精确包版本及归档，再生成并部署正式目录。部署后核对索引和市场散列。npm 组织授权、正式标签与 Pages 部署仍待联合发行。见[版本表](release-0.1.0.md)。

当前匿名查询七个 npm 包名及正式 Pages 目录均返回 404。CLI 的发布包会引用这些插件的准确版本。先完成插件的匿名回读，再验证可独立安装的 CLI 候选。
