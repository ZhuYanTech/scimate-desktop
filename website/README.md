# SciMate 产品官网

本目录保存产品官网源码。准备脚本将页面、素材和当前仓库的更新日志与首发说明组装为可独立部署的静态目录。`index.html` 为产品首页，`document.html` 为指南、更新日志和首发说明的共用模板，样式和图片通过相对路径加载。`header.html` 在构建时插入各个页面。正文、移动菜单与所有导航都可以在关闭 JavaScript 时使用。少量本地脚本提供主题切换、平台提示、键盘关闭菜单与复制命令。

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

首页与指南使用同一版本 GitHub Release 的固定文件地址。首页始终提供四个手动选项，只在识别到可靠的平台信息时标注推荐。`docs/installation.md`、`docs/project-apps.md`、`CHANGELOG.md` 与 `changelog/0.1.0/RELEASE.md` 直接生成对应页面。部署工作流在上传前匿名比对 GitHub Release 清单和各资产的 SHA-256。

## 字体

正文、导航、按钮与发行文档使用阿里妈妈方圆体 VF，版权归淘宝（中国）软件有限公司（阿里妈妈）所有。官方声明允许嵌入式使用，限制重新分发、修改与商业标识用途。页面通过 `@font-face` 引用阿里 CDN 的原始 WOFF2，首次加载约 2.41 MB。网络不可用时浏览器回退至系统无衬线字体。品牌字使用系统字体，安装命令使用等宽字体。[字体与官方声明](https://www.iconfont.cn/fonts/detail?cnid=pOvFIr086ADR) · [Alibaba Fonts](https://www.alibabafonts.com/#/more)

## 素材与上游参考

- `assets/scimate.png` 来自本仓库的 `app/brand/web/`。`assets/research.webp` 和 `assets/research-mobile.webp` 分别截取桌面与手机宽度下的总览，使用 SciMate 宿主与科研项目应用的运行界面，研究内容为演示数据。
- PenguinHarness 的公开官网源码位于 [`packages/landing`](https://github.com/Prism-Shadow/penguin-harness/tree/24e2bc6060a4086538fcabbfa1dc68f69d03f936/packages/landing)。[组装脚本](https://github.com/Prism-Shadow/penguin-harness/blob/24e2bc6060a4086538fcabbfa1dc68f69d03f936/scripts/build-site.mjs)将 landing、文档与组件展示合一，[Pages 配置](https://github.com/Prism-Shadow/penguin-harness/blob/24e2bc6060a4086538fcabbfa1dc68f69d03f936/.github/workflows/pages.yml)发布 `packages/landing/dist` 到 <https://penguin.ooo/>。该上游代码采用 [Apache-2.0](https://github.com/Prism-Shadow/penguin-harness/blob/24e2bc6060a4086538fcabbfa1dc68f69d03f936/LICENSE)，字体等受[第三方条款](https://github.com/Prism-Shadow/penguin-harness/blob/24e2bc6060a4086538fcabbfa1dc68f69d03f936/THIRD-PARTY-NOTICES.md)约束。
- 本版按 2026-12-09 线上中文站与 [landing 源码 b278a3b](https://github.com/Prism-Shadow/penguin-harness/tree/b278a3bc10bdc0251d04b10d05c3fc01bdf3f913/packages/landing/src)调整。`sections/hero.tsx`、`styles.css`、`components/browser-frame.tsx` 与 `components/section.tsx` 是排版、点阵、窗口框和段落间距的参考。构建产物附[来源及修改声明](assets/landing-notice.txt)和 Apache-2.0 许可证。SciMate 品牌与宿主声明见[项目 NOTICE](../NOTICE.md)。
