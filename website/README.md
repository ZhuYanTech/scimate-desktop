# SciMate 产品官网

本目录保存产品官网源码。准备脚本将页面、素材和当前仓库的更新日志与首发说明组装为可独立部署的静态目录。`index.html` 为产品首页，`document.html` 为更新日志和首发说明的共用模板，样式和图片通过相对路径加载。站点不依赖 SciMate 网关、Node、外部字体或 JavaScript。

## 本地预览

从仓库根目录执行，需要 Python 3.9+ 和网络来安装固定版本的 Markdown 渲染器。

```sh
site_dir="$(mktemp -d)"
python3 -m venv "$site_dir/env"
"$site_dir/env/bin/pip" install -r website/requirements.txt
"$site_dir/env/bin/python" -I scripts/prepare-product-site.py "$site_dir/public"
python3 -m http.server 8080 --bind 127.0.0.1 --directory "$site_dir/public"
```

在浏览器打开 <http://127.0.0.1:8080/>，按 Ctrl+C 停止。更新源码后，在新的空目录再次执行准备命令。

## 部署

将准备脚本生成目录中的所有文件原样复制到静态主机的公开目录，保留文件层级并启用 HTTPS。入口为部署目录的 `index.html`。站点支持域名根目录和 `/scimate-desktop/` 之类的子路径，无需构建或配置 SPA 回退。[打开 SciMate 官网](https://zhuyantech.github.io/scimate-desktop/)

使用 GitHub Pages 时，在仓库 Settings → Pages 将 Source 设为 GitHub Actions。经发布负责人确认后，从默认分支手动运行 [SciMate product website](../.github/workflows/product-site.yml)。它只上传上述静态文件；部署成功后，该运行会给出实际网址。

更新根 `CHANGELOG.md` 和 `changelog/0.1.0/RELEASE.md` 后重新生成站点，两者直接成为官网更新日志和首发说明。新版本还需更新准备脚本中的版本路径及首页候选构建链接。GitHub Actions 的下载需要登录，工件会过期；有公开 Release 后再切换下载入口。保留可访问的源码路径。

## 素材与上游参考

- `assets/scimate.png` 来自本仓库的 `app/brand/web/`。`assets/research.webp` 和 `assets/research-mobile.webp` 分别截取桌面与手机宽度下的总览，使用 SciMate 宿主与科研项目应用的运行界面，研究内容为演示数据。
- PenguinHarness 的公开官网源码位于 [`packages/landing`](https://github.com/Prism-Shadow/penguin-harness/tree/24e2bc6060a4086538fcabbfa1dc68f69d03f936/packages/landing)。[组装脚本](https://github.com/Prism-Shadow/penguin-harness/blob/24e2bc6060a4086538fcabbfa1dc68f69d03f936/scripts/build-site.mjs)将 landing、文档与组件展示合一，[Pages 配置](https://github.com/Prism-Shadow/penguin-harness/blob/24e2bc6060a4086538fcabbfa1dc68f69d03f936/.github/workflows/pages.yml)发布 `packages/landing/dist` 到 <https://penguin.ooo/>。该上游代码采用 [Apache-2.0](https://github.com/Prism-Shadow/penguin-harness/blob/24e2bc6060a4086538fcabbfa1dc68f69d03f936/LICENSE)，字体等受[第三方条款](https://github.com/Prism-Shadow/penguin-harness/blob/24e2bc6060a4086538fcabbfa1dc68f69d03f936/THIRD-PARTY-NOTICES.md)约束。
- SciMate 官网的 HTML、样式和文案在此目录独立维护。SciMate 品牌与宿主声明见[项目 NOTICE](../NOTICE.md)。
