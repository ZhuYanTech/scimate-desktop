# SciMate 0.1.0 部件版本

| 部件 | 版本 | 发行位置 |
| --- | --- | --- |
| SciMate 服务与桌面 | 0.1.0 | 根目录 `package.json`。桌面发行由受保护标签和环境控制。 |
| PenguinHarness 兼容基线 | 0.2.21 | 根目录 `penguinUpstreamCommit` 固定到 `6e3b4adc6600857ffca1512f00b08d93aea3b2cc`。 |
| 科研项目 `research-pm` | 0.1.0 | 桌面随附，应用构建提交 `0978084`。宿主支持经校验的旧版 1.1.3 和 1.1.4。 |
| 十一个系统应用 | 0.1.0 | 同一提交构建的系统应用包，随桌面发行。 |
| 七个首批再发行插件 | 0.1.0 | 独立插件构建提交 `aafcb5e`。原供应方 Penguin，发行方 ZhuYanTech。 |

应用与插件仓库各自维护 npm 与 Pages 发行流程。独立服务需要科研项目包时，按[应用中心指南](project-apps.md)从固定提交构建并导入。[历史应用构建](https://github.com/ZhuYanTech/scimate-apps/actions/runs/47499030258) · [历史插件构建](https://github.com/ZhuYanTech/scimate-plugins/actions/runs/47499779238)

部署者可以独立运行 SciMate 服务。系统应用的内置实现可在没有发行目录的情况下打开。安装正式系统包需宿主管理员审核，远程系统发行目录由 `SCIMATE_ENABLE_OFFICIAL_SYSTEM_APPS=1` 显式启用。项目应用的管理员收录和项目所有者授权分别生效。 [应用接入与恢复](project-apps.md)

桌面与服务源码的固定发行提交是 `651d82641e5480624f03e9d45efb088826f8250d`。Mac 安装包未经 Apple 公证，Windows 安装器未签 Authenticode，公开自动更新通道尚未启用。[首发说明](../changelog/0.1.0/RELEASE.md) · [下载、校验与首次启动](installation.md) · [GitHub Release](https://github.com/ZhuYanTech/scimate-desktop/releases/tag/v0.1.0)
