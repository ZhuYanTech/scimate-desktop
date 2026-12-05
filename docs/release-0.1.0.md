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

发布前核对事项 36 的高优先级验收结论、同批应用与插件实物、桌面四个架构构建和三平台安装升级、正式签名及有效的 npm 组织权限。正式标签、npm `latest` 与对外目录由发布负责人统一协调。 [桌面发行步骤](desktop-release.md) · [插件托管说明](plugin-hosting-release.md)
