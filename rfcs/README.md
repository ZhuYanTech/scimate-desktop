# SciMate RFCs

SciMate 使用 `SRFC` 记录会影响用户的长期契约。每项设计单独提交中英文规格 PR，说明迁移、验收和回退依据。实现 PR 引用规格 PR，评审可在规格开放期间验证实现。PenguinHarness 的 [PRFC 原文](../source/rfcs/README.zh.md)、历史和署名由上游维护。

## 从仓库根目录运行

```sh
npm ci --prefix tools/artspec --ignore-scripts
cli=tools/artspec/node_modules/.bin/artspec
"$cli" allocate-rfc --base origin/main
"$cli" check-rfcs --base origin/main --check-open-prs
"$cli" check-changelog --base origin/main
```

无 `origin/main` 时使用本地已核实的合并基线。编号查询及标签管理使用已认证的 GitHub CLI。英文主文件名为 `SRFC-NNNN-slug.md`，中文对应文件为 `SRFC-NNNN-slug.zh.md`。填写 Feature Name、Start Date、Category，正文按本目录现有提案组织。每次 PR 每项 RFC 至多新增一个语义版本，两种语言同步。PR 正文勾选 `- [x] 已按照 artspec-rfcs 书写 RFC`。新提案标签为 `request-for-comments`，修订使用 `rfc-revision`。

新日志的每对文件放在 `changelog/entries/unreleased/`。旧版 `changelog/0.1.0/` 是已公开的发行证据，保存了校验清单和实机记录。迁移日志时继续保留它们的原始地址和内容。

## 工具来源

工具锁定到 [ArtSpec v0.3.7](https://github.com/Prism-Shadow/artspec/releases/tag/v0.3.7)，发布包的 SHA-256 是 `e1234205581d1c311288d6315ed07195e9565fa90f59ca267e088abba9519681`。锁文件用 SHA-512 校验相同字节。升级时对照发布资产、[官方规范](https://github.com/Prism-Shadow/artspec/tree/550f970d07a8deb17b9a8c98ab1e14bae8ed5c37/skills)及 CI 的实际 CLI 版本。该提交的共享 changelog 工作流在消费仓库中会下载 v0.2.2，因此本仓库的检查直接执行锁定的 CLI。`source/` 内模板使用 PenguinHarness 的章节与语言约定，根目录遵循上面链接的官方双语模板。请勿在仓库根目录运行覆盖式初始化。
