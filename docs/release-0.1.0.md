# SciMate 0.1.0 版本与发布状态

| 部件 | 版本 | 发行位置 |
| --- | --- | --- |
| SciMate 服务与桌面 | 0.1.0 | 根目录 `package.json`。桌面发行由受保护标签和环境控制。 |
| PenguinHarness 兼容基线 | 0.2.21 | 根目录 `penguinUpstreamCommit` 固定到 `6e3b4adc6600857ffca1512f00b08d93aea3b2cc`。 |
| 科研项目 `research-pm` | 0.1.0 | 应用构建候选 `0978084`。宿主支持经校验的旧版 1.1.3 和 1.1.4。 |
| 十一个系统应用 | 0.1.0 | 同一应用候选的发行清单，随启动部署或待正式目录审核安装。 |
| 七个首批再发行插件 | 0.1.0 | 插件构建候选 `aafcb5e`。原供应方 Penguin，发行方 ZhuYanTech。 |

应用候选和插件候选已有 GitHub Actions 可下载工件。正式 npm 与 Pages 由各自的受保护发布工作流写入。 [应用候选](https://github.com/ZhuYanTech/scimate-apps/actions/runs/47499030258) · [插件候选](https://github.com/ZhuYanTech/scimate-plugins/actions/runs/47499779238)

部署者可以独立运行 SciMate 服务。系统应用的内置实现可在没有发行目录的情况下打开。安装正式系统包需宿主管理员审核，远程系统发行目录由 `SCIMATE_ENABLE_OFFICIAL_SYSTEM_APPS=1` 显式启用。项目应用的管理员收录和项目所有者授权分别生效。 [应用接入与恢复](project-apps.md)

事项 36 的产品文档审阅要求已用于首页版本与证据层级、服务完整冷启动与回环监听、应用角色与更新边界、科研包版本及授权说明。发布前核对同批应用与插件实物、桌面四个架构构建和三平台安装升级、正式签名及有效的 npm 组织权限。正式标签、npm `latest` 与对外目录由发布负责人统一协调。 [桌面发行步骤](desktop-release.md) · [插件托管说明](plugin-hosting-release.md)


## 候选验收

| 检查 | 结论与证据边界 |
| --- | --- |
| 独立网页服务 | 本地集成 `833127f` 的干净副本完成根 `setup → build → start`。本机页面 HTTP 200，匿名账户接口 401，首次认领文件已生成。网关和内部原生后端默认仅监听回环。 |
| 四架构安装器及本地替换 | 同树公开快照 `935033f` 已在 GitHub Actions 实测 macOS arm64、macOS x64、Windows x64、Linux x64 的完整安装包，使用正常安装器或本地替换在同一安装配置中复验 0.1.0 → 0.1.1。 |
| Apple Silicon 隔离 npm 更新 | 桌面专线 `c71fc39` 加应用宿主 `f08336b` 的完整包实测 0.1.0 → 0.1.2，重组 11 个 npm 分片，保留同一项目与安装标识。错误签名、缺片和安装前重验失败保留旧版。更新探针调用正常引擎。 |
| macOS x64、Linux x64、Windows x64 隔离 npm 更新 | 另行使用完整测试包、一次性签名材料和 GitHub Actions 运行器的回环仓库演练。Windows 使用真实 Authenticode 校验。 |

[四架构安装器](https://github.com/ZhuYanTech/scimate-desktop/actions/runs/47502941225) · [带审核应用包和独立 npm 演练](https://github.com/ZhuYanTech/scimate-desktop/actions/runs/47505736109)

本阶段交付候选供验收，正式发行暂缓。
