# SciMate 桌面发布与服务更新

根目录 `package.json` 是产品版本的唯一来源。当前产品版本为 `0.1.0`，`source/` 内的 `0.2.22` 用于记录 PenguinHarness 上游兼容基线。桌面安装包沿用 `Zhuyan SciMate`、`com.zhuyan.scimate`、当前用户配置目录和现有首次引导。服务版以 `npm start` 独立运行，在账户菜单的应用信息中提示新版本，由运维部署。服务端拒绝通过版本 API 触发自动安装。

此前显示 `0.2.21` 的本机临时包需手动换装首个正式版本。先退出旧应用，保留现有配置与数据目录，安装相同架构的正式包。

## 发行物和校验

| 平台 | 首次安装 | 客户端更新 |
| --- | --- | --- |
| macOS arm64 和 x64 | Developer ID 签名、Apple 公证和装订的 DMG | 同架构已签名、已装订应用的 ZIP |
| Windows x64 | Authenticode 签名和时间戳的 NSIS | 同一个 NSIS 安装程序 |
| Linux x64 | AppImage | 同一个 AppImage |

`@zhuyan-tech/scimate-desktop@latest` 指向签名发行清单。客户端要求显式 `scimate-stable` 和 `latest` 同时指向同一版本，过渡状态和单独设置的候选标签均不会提供更新。清单签名覆盖版本、发布时间、平台、架构、文件名、尺寸和 SHA-256，以及每个有序分片的包名、精确版本、位置、字节数与散列。分片固定在 `@zhuyan-tech/scimate-desktop-payload`。macOS arm64 ZIP 首片使用产品版本，其余分片使用包含平台和序号的精确版本，例如 `0.1.0-darwin-arm64-zip.2`。单个 npm tarball 至多 32 MiB，发行包没有安装脚本。客户端只读 npm 元数据和 tarball 中两个指定文件，逐片校验并验证重组文件。生产更新始终读取 npm 公共源，信任构建时内嵌的 Ed25519 公钥。

桌面按照检查、下载安装器、确认重启执行。安装前重新确认 npm 最新清单和完整文件，只有高于当前版本的相同清单才可执行。macOS 同时核验待安装应用的版本、标识及已有签名要求，退出后在同一文件系统原子交换应用。Windows 保留原生 NSIS 安装流程，启动安装程序前重新验证 Authenticode。Linux 在同一文件系统准备 AppImage，应用退出后原子替换。服务退出路径先结束内嵌服务并释放数据锁。

## 候选构建

无正式密钥的候选工作流构建两种 Mac DMG、Windows NSIS 和 Linux AppImage。启用 `rehearse_upgrade` 时，它用一份临时的 0.1.1 安装器替换隔离安装的 0.1.0，核对实际窗口版本、桌面登录、安装标识是否保留，以及退出后服务端口和锁是否释放。Windows 的无签名候选通过安装器演练，正式更新仍须通过 Authenticode。

GitHub Actions 的 `scimate-desktop-build.yml` 支持在已完成公开审计的源码上构建候选。候选和正式安装器都从固定应用提交重建并校验科研 ZIP 与 11 个系统包，打入各自的资源目录。工作流的 `rehearse_npm` 使用完整测试包与回环 npm 仓库验证实际桌面更新引擎，证据与本地替换分开记录。Windows 演练只在 GitHub 托管的一次性运行器生成当前用户不可导出的测试私钥，并在该运行器临时信任公钥证书。更新仍使用系统 Authenticode 校验，结束后清理证书。两个 Linux 作业从锁定的 `node-pty` 源码在 manylinux 2.28 容器内构建 x64 和 arm64 绑定。安装器作业回读两个架构并检查 glibc 符号版本。Mac 本地构建可使用这些 CI 物料，或在 Docker 支持两种架构的机器上自行构建。

```sh
SCIMATE_PTY_DIR=/absolute/path/to/portable-pty npm run desktop:pack
```

联调包可将 `SCIMATE_APP_CATALOG` 指向科研候选目录，将 `SCIMATE_SYSTEM_APP_CATALOG` 指向系统候选目录。需先合入应用组的宿主和 staging 合同。正式打包由受保护构建为同一批审计物料显式设置 `SCIMATE_BUNDLED_APP_CATALOG` 和 `SCIMATE_BUNDLED_SYSTEM_APP_CATALOG`，分别暂存已校验的科研 ZIP 和系统 tgz。桌面打包同时生成服务端声明，并在 Electron 打包前执行桌面类型检查。

本地 ad hoc 应用可用 `SCIMATE_DESKTOP_DIR` 指向隔离配置。测试 npm 更新应使用独立的回环 npm registry 和一次性签名公钥，分别在隔离构建副本执行 `scripts/build-desktop.sh`。将 `SCIMATE_DESKTOP_KIND` 设为 `fixture`，`SCIMATE_DESKTOP_FIXTURE` 指向按下例创建的 JSON 文件。此类应用使用独立 bundle ID 和默认数据目录。为测试进程同时指定隔离的 `SCIMATE_DESKTOP_DIR` 和 `SCIMATE_DESKTOP_UPDATE_PROBE=1`，即可使已有检查、下载、安装命令依次运行并记录状态。正式构建会检查打包后的程序中没有这些测试入口。

```json
{
  "version": "0.1.1",
  "registry": "http://127.0.0.1:49351/",
  "publicKey": "<Ed25519 SPKI DER base64>"
}
```

## 首次授权

1. 在公开的 `ZhuYanTech/scimate-desktop` 建立经过许可、归属、隐私和密钥审计的独立源码快照。保留上游许可证、第三方声明、改动说明和必要资源。审计仅限清单中的文件，排除私有历史、运行数据、凭据、个人配置、缓存和验收截图。
2. 对默认分支 `main` 和 `v*` 正式标签配置 GitHub 保护规则。限制标签创建和更新，关闭删除权限，限制发布环境到这些标签并设发布负责人。工作流核对受保护标签、产品版本、发布仓库及默认分支祖先关系。
3. 由发布负责人生成并保管 Ed25519 私钥，在 `app/release/update-trust.json` 审阅提交 SPKI DER 的 base64 公钥。将 PKCS#8 DER 的 base64 私钥作为 `desktop-npm-release` 环境的 `SCIMATE_UPDATE_SIGNING_KEY`。先确认公钥对应后再签正式安装器。Mac 的 `desktop-apple-signing` 环境需要 `APPLE_CSC_LINK`、`APPLE_CSC_KEY_PASSWORD`、`APPLE_NOTARY_KEY_BASE64`、`APPLE_NOTARY_KEY_ID` 和 `APPLE_NOTARY_ISSUER`。Windows 的 `desktop-windows-signing` 环境需要已获授权并能在 runner 进行 Authenticode 签名的 `WIN_CSC_LINK` 和 `WIN_CSC_KEY_PASSWORD`。目前工作流接收可由 electron-builder 导入的签名凭据。需要硬件令牌或云签的证书应先在隔离作业验证其供应商集成。
4. 两个名称均从真实 `0.1.0` 开始。签名安装器的 `prepare` 成功后，使用同一运行的 ID 执行 `prepare-npm`，下载 `npm-first-publication-0.1.0`。npm 所有者从该目录核对输出的 SHA-256，使用本人交互认证和两步验证依次执行 `first-publication.txt` 给出的 `npm publish`。两个精确归档均使用 `candidate-0-1-0`。执行 `node scripts/scimate-npm-release.mjs verify-first-publish <已签名的归档目录>`，确认公开读取的归档与审核字节一致。核对 `scimate-stable` 尚未设置。
5. 两包读回后配置 npm Trusted Publisher。组织为 `ZhuYanTech`，仓库为 `scimate-desktop`，工作流为 `scimate-desktop-release.yml`，环境为 `desktop-npm-release`。两包启用 `npm publish`，主包另外启用 `npm dist-tag`。CI 使用 npm 11.21.0 的 GitHub OIDC。

| 目标 | 托管 runner | 受保护环境 |
| --- | --- | --- |
| macOS arm64 | `macos-15` | `desktop-apple-signing` |
| macOS x64 | `macos-15-intel` | `desktop-apple-signing` |
| Windows x64 | `windows-2025` | `desktop-windows-signing` |
| Linux x64 | `ubuntu-24.04` | `desktop-release-build` |
| Linux PTY arm64 / x64 | `ubuntu-24.04-arm` 和 `ubuntu-24.04` | 只读构建 |

签名参数在 GitHub 仓库的 Settings → Environments 添加。审批环境和签名密钥就绪后，可从受保护标签重新运行构建。无密钥的候选构建可在经过审计的候选分支运行。

```sh
gh workflow run scimate-desktop-build.yml --repo ZhuYanTech/scimate-desktop --ref <候选分支>
gh workflow run scimate-desktop-release.yml --repo ZhuYanTech/scimate-desktop --ref v0.1.0 -f operation=prepare
```

## 发布、恢复和回撤

在确认正式发布授权后，针对与根版本相同的受保护标签手动运行 `scimate-desktop-release.yml`。

1. 运行 `prepare`，构建并验证四个平台和六份安装物料。核对签名、公证、时间戳、平台、架构和归档散列。记录成功运行 ID，保留同一批已签名的原件。
2. 运行 `publish-candidate`，填入 `prepare` 的运行 ID。工作流验证物料对应同一提交，重建原签名清单，验证首次人工上传的精确字节，再通过 OIDC 发布余下分片。匿名取回、重组和验证六份成品，随后核对 GitHub 草稿的安装器、清单和散列。已有 npm 版本仅在读回内容一致时跳过，已有 GitHub 物料也按散列读回。
3. 最终验收通过后运行 `promote`。在 `expected_latest` 填入已回读的当前激活版本，首次填 `-`。工作流核对 GitHub 草稿物料，发布下载页，再次匿名重组 npm 物料，依次更新 `latest` 和 `scimate-stable` 并回读确认。若下载页已发布而 npm 切换失败，脚本尝试恢复此前的稳定状态。重跑前回读两个标签和签名版本。
4. 网络或执行中断后，重用同一 `prepare` 运行的原始产物和标签。重新签名或重新构建可能生成不同字节。已占用的分片版本有不同散列时应停止，找回同一批原件或使用更高的产品版本。不要覆盖 npm 版本或 GitHub 已在用物料。
5. 回撤时针对待撤版本运行 `withdraw`。在 `expected_latest` 填入该版本，`restore_version` 填入要恢复的已签名旧版。首发没有旧版时填 `-`，移除 `scimate-stable` 后尝试移除 `latest`。如果 registry 保留或推断 `latest`，缺少稳定标签仍会停用客户端更新。装有较高版本的客户端不会自动降级。给这些用户发布更高的修复版本。同步更新 GitHub 发行说明及运维发布记录，避免手动下载已经撤回的版本。

注册表与物料的匿名读回由脚本直接完成。GitHub 下载页和 npm 标签分别记录实际状态。发布负责人应在凭据首次启用后回读实际 OIDC 权限、签名结果和对应平台升级，再批准正式切换。

- [npm Trusted Publishing](https://docs.npmjs.com/trusted-publishers/)
- [npm Staged Publishing](https://docs.npmjs.com/staged-publishing/)
- [GitHub 托管 runner](https://docs.github.com/en/actions/reference/runners/github-hosted-runners)
