# 编制 SciMate 发行草稿

`CHANGELOG.md` 每版保留一条用户可见的变化。`changelog/<版本>/RELEASE.md` 保存该版的安装方式、变化和验收范围。`candidate.json` 锁定原始候选运行、工件、大小、外层 SHA-256、作业和过期时间。`SHA256SUMS` 对应解压后的六份桌面文件和一份服务源码包。准备工具只读 Git 和 GitHub，所有输出写入本地新目录。

## 重建 0.1.0 审阅包

在含这些文件的工作区根目录执行。需要 Python 3.8+、Git 和 gzip。首次下载需已登录且有 Actions 工件读取权限的 GitHub CLI。使用 `freeze` 时，gh 还须支持 `api --allow-escape-sequences` 以读取原始作业日志。

```sh
version=0.1.0
commit=651d82641e5480624f03e9d45efb088826f8250d
run=47514495589
cache=artifacts/first-release-review/cache
output="$(mktemp -d)/review-$version"
# 若本地尚无该提交，获取公开候选分支，再核对完整 SHA。
git cat-file -e "$commit^{commit}" || git fetch --no-tags https://github.com/ZhuYanTech/scimate-desktop.git refs/heads/candidate/desktop-final-npm-matrix
python3 -I scripts/release-draft.py prepare "changelog/$version/candidate.json" "$cache" "$output" --download
(cd "$output/assets" && shasum -a 256 -c ../SHA256SUMS)
```

已保留原始 ZIP 时可去掉 `--download` 离线重建。每个 ZIP 保存在 `<cache>/<工件 ID>/archive.zip`。提交的工件散列来自该次 GitHub 运行，不要以另一运行的同名安装器替换。Actions 工件过期后仍可使用这些锁定的原始 ZIP。`prepare` 先核对源码树、根版本和外层大小／SHA-256，严格匹配内层文件名并读完每个成员验证 CRC。最后检查与随版本保存的内层 SHA-256 完全一致，才移入输出目录。对新输出目录可反复执行。

服务包从指定 Git 对象导出，使用固定目录前缀和归档权限，再以 `gzip -n -6` 压缩。没有工作目录的安装依赖、运行数据和用户配置。重建时使用与记录一致的归档工具；不同 gzip 实现或 Git 归档格式更新可能产生不同的压缩字节，此时保留并验证首轮审阅的原件。服务首次构建需要网络，其中上游基准任务内容随上游分支变化；归档校验承诺针对交付字节。

## 下一版

1. 选定新版本已审查的公开提交，核对根 `package.json`、发行范围、上游兼容版本及应用清单。为新版本增加 `changelog/<版本>/RELEASE.md` 和更新日志条目。公开候选与私有开发历史分开保管。
2. 先将[下一版演练补丁](next-desktop-rehearsal.patch)审入公开候选。当前 `651d826` 的安装替换和隔离 npm 演练均写死 0.1.0 → 0.1.1。补丁从根产品版本派生下一测试补丁号，分别核对标准安装器版本、隔离更新起止版本，并保留已有测试版本的兼容性。已在干净候选副本执行 `git apply --check`、`git apply`、`node --check` 和 `actionlint`，把该副本根版本改为 0.1.1 后实际读回 0.1.1 → 0.1.2 测试配置。采用时在候选工作区运行 `git apply --check /absolute/path/to/next-desktop-rehearsal.patch`，审阅后以 `git apply` 应用。随后在该版的真实候选提交上运行四平台 `scimate-desktop-build.yml`，参数为 `rehearse_npm=true`、`rehearse_upgrade=false`。补丁属于下一轮演练准备，首发工件仍对应公开提交 `651d826`。
3. 运行成功后用下面两条命令生成该版清单与草稿。把示例变量替换为本次的真实值。`freeze` 从原生作业日志检查每个标准安装器两次启动的版本以及更新后的架构、版本、进程和安装标识。发行维护者还应根据该版的源代码和日志复核负面用例、包内版本、平台签名与安装说明。

```sh
# version、commit、run 指向新版；target_dir 必须尚不存在。
python3 -I scripts/release-draft.py freeze "$version" "$commit" "$run" > "changelog/$version/candidate.json.tmp" && mv "changelog/$version/candidate.json.tmp" "changelog/$version/candidate.json"
python3 -I scripts/release-draft.py prepare "changelog/$version/candidate.json" "$cache" "$target_dir" --download
```

4. 在独立副本从交付的源码包完成根 `setup → build → start`，再核对本机页面、匿名接口和认领文件。macOS 再用根启动器以隔离配置验证。审核该版 `SHA256SUMS` 后保存在相应版本目录，在第二个空输出目录重建并核对散列。归档首轮 ZIP、安装器原件和服务源码包，下载页面可用期与本地保留期分别记录。
5. 正式签名、安装和更新复验完成后，单独审阅正式发行说明，替换临时候选链接与签名状态，重新生成正式校验文件。原工作流 `publish-candidate` 会写 npm 并创建 GitHub 草稿，`promote` 会公开发行并切换 npm 标签；本地准备不调用它们。正式工作流默认 `--generate-notes`，发布负责人必须在公开前把已审定正文写入正式草稿并回读。`prepare` 的四目标六份签名安装物料与本地候选保留在不同目录；正式元数据 `envelope.json`、`SHA256SUMS.desktop` 由受保护流程从正式签名字节生成。服务随标签提供源码，另附自制服务归档时须单独审查并校验该正式提交。

## 0.1.0 的来源及发布条件

| 位置 | 已核对的身份 |
| --- | --- |
| 候选验收时的公开 `main` | `425539a3eef83e8141cf46d184dcc1e8bedaad44` |
| 公开首发候选 | `candidate/desktop-final-npm-matrix` 的 `651d82641e5480624f03e9d45efb088826f8250d`，比上述基线多 14 个提交 |
| 验收源码树 | `6595ae8d6e5fcb2cab1c15e767f81d6a03c752fd` |

标准桌面包来自同一 GitHub Actions 运行 **47514495589**。四个平台各自两次启动读回 0.1.0 和桌面会话 HTTP 200；隔离更新时项目和安装标识保留，坏签名及缺片用例保留旧版。macOS arm64 重组 10 片，macOS x64、Windows x64 和 Linux x64 各 11 片。标准 Windows 安装器没有 Authenticode 签名，临时证书只用于更新演练；macOS 应用使用 ad hoc 签名。较早首发文档中的 Windows 安装交接故障已由本次同树复验关闭。正式更新按钮的人工点击及正式签名安装仍待验收。[最终矩阵](https://github.com/ZhuYanTech/scimate-desktop/actions/runs/47514495589)

截至 2026-12-09，公开仓库没有发行标签或 Release。首发受保护工作流要求正式标签的提交已包含于公开 `main`，因此还需评审并纳入候选改动。候选的 `app/release/update-trust.json` 仍为 `publicKey: null`。发布负责人需提供并审查正式 Ed25519 公钥及匹配私钥，配置 Apple Developer ID 签名和公证、Windows Authenticode 及时间戳、npm 所有者与 Trusted Publisher，再对该批签名原件做平台安装和升级复验。正式 npm 两个包用于签名清单和分片；它们不提供网页服务安装命令。[候选中的正式发布规程](https://github.com/ZhuYanTech/scimate-desktop/blob/651d82641e5480624f03e9d45efb088826f8250d/docs/desktop-release.md)

README 和官网目前可用「查看 0.1.0 候选与桌面试用」指向[四架构运行](https://github.com/ZhuYanTech/scimate-desktop/actions/runs/47514495589)，「部署网页服务」指向[固定候选的服务说明](https://github.com/ZhuYanTech/scimate-desktop/blob/651d82641e5480624f03e9d45efb088826f8250d/README.md#网页服务的安装与运行)，「正式发行」指向[发行列表](https://github.com/ZhuYanTech/scimate-desktop/releases)。正式发行后且匿名下载验证通过，再启用版本页 `/releases/tag/v0.1.0` 及 `/releases/download/v0.1.0/<实际文件名>`。上游的独立 CLI、Docker、浏览器扩展及安装脚本均不属于本次 SciMate 交付。[上游更新日志](https://github.com/Prism-Shadow/penguin-harness/blob/main/CHANGELOG.md) · [上游发行示例](https://github.com/Prism-Shadow/penguin-harness/releases/tag/v0.2.21)
