# 0.1.0 候选复验记录

2026-12-09 从 `651d82641e5480624f03e9d45efb088826f8250d` 和运行 `47514495589` 重建了本地审阅包。四份 Actions 原始 ZIP 均已完整保存；总共六份内层桌面文件，加一份由该提交导出的服务源码包。在第二个空目录仅靠 Git 对象和已缓存的 ZIP 重新生成，七项 SHA-256 全部相同。[外层归档、作业及到期时间](candidate.json) · [实际交付文件 SHA-256](SHA256SUMS)

| 交付物 | 本机检查 | 原生运行证据 |
| --- | --- | --- |
| Apple Silicon DMG 和 ZIP | `hdiutil verify` 并只读挂载 DMG，用 `ditto` 解开 ZIP。两个应用均为 `com.zhuyan.scimate`、0.1.0、Mach-O arm64；`codesign --verify --deep --strict` 均通过，`Signature=adhoc`，两者 CDHash 相同 | 从 DMG 复制到独立位置，用同一空配置实启两次。两次均读回 0.1.0 和桌面会话 HTTP 200，安装 ID 保留，退出释放网关端口和数据锁。[原生 CI](https://github.com/ZhuYanTech/scimate-desktop/actions/runs/47514495589/job/145657241722) |
| Intel Mac DMG 和 ZIP | 同样挂载和解包，两个应用均为 `com.zhuyan.scimate`、0.1.0、Mach-O x86_64，深度签名校验通过，均为 ad hoc 且 CDHash 相同 | Intel runner 两次启动通过。此次审阅机器为 Apple Silicon，未安装 Intel 转译运行环境。[原生 CI](https://github.com/ZhuYanTech/scimate-desktop/actions/runs/47514495589/job/145657241682) |
| Windows x64 NSIS | 标准安装器 PE 的证书表偏移和长度均为 0。NSIS 启动外壳为 i386 PE，构建日志明确记录所装应用的目标为 x64 | Windows runner 实际安装后两次读回 0.1.0 和 HTTP 200。另一个更新测试载荷才包含临时 Authenticode 签名。[原生 CI](https://github.com/ZhuYanTech/scimate-desktop/actions/runs/47514495589/job/145657241748) |
| Linux x86-64 AppImage | ELF 机器号 62，AppImage 类型 2；完整外层及内层散列校验通过 | Linux runner 两次启动读回 0.1.0 和 HTTP 200；隔离更新后还按完整 AppImage 校验了替换结果。[原生 CI](https://github.com/ZhuYanTech/scimate-desktop/actions/runs/47514495589/job/145657241731) |
| 独立服务源码 | Git 归档记录候选完整提交，保留 `NOTICE.md`、上游许可和第三方声明。新解压副本执行根 `npm run setup`、`npm run build` 均成功 | 先用 `npm start`、再用 `zsh '启动 SciMate.command' --no-open` 分别冷启动，使用两个独立空数据目录。两次均返回首页 200、匿名 `/api/me` 401，生成首次认领文件，退出后两端口释放 |

服务安装首次下载锁定的 61 MiB Git 运行文件时速度较慢，中止重复传输后复用了同一版本的原始下载缓存；根构建脚本按上游锁定 SHA-256 重新校验。服务交付包与用于解压、安装和启动的归档逐字节一致。复验机器使用 Git 2.54.0（Apple Git-157）和 Apple gzip 487.40.2。

通过 GitHub API 重新取得原生作业日志，对比标准包两次启动结果、隔离更新实际启动的旧版、更新后的架构和版本、旧新进程、分片数及安装标识。另在临时 Git 仓库用模拟 0.1.1 及四份合成 ZIP 验证本地草稿工具：两次生成七份相同资产；故意改错版本或破坏单个 ZIP 字节时均失败且没有留下输出目录。这项测试覆盖工具的新版本参数。下一版产品仍需提交真实版本并运行其原生矩阵。[复现命令、正式签名条件与下一版规程](../../docs/release-draft.md)
