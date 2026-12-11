"""Build localized landing, guide and proposal routes in the static site."""
import os
import re
from html import escape
from pathlib import Path
from string import Template

import markdown
from markdown.extensions.toc import slugify_unicode

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / 'website'
REPO = 'https://github.com/ZhuYanTech/scimate-desktop'
RELEASE = REPO + '/releases/download/v0.1.0/'


def link(url, label):
    return f'<a href="{escape(str(url), quote=True)}">{escape(label)}</a>'


def article(text):
    html = markdown.markdown(text, extensions=['tables', 'fenced_code', 'toc', 'attr_list'],
                             extension_configs={'toc': {'slugify': slugify_unicode}})
    return html.replace('<pre>', '<pre tabindex="0">').replace('<table>', '<div class="table-wrap" tabindex="0"><table>').replace('</table>', '</table></div>')


def listing(items):
    return '<ul>' + ''.join(f'<li>{item}</li>' for item in items) + '</ul>'


def build_pages(out):
    shell = Template((SITE / 'docs/page.html').read_text())
    nav = Template((SITE / 'header.html').read_text())
    zh_home = (SITE / 'landing/index.zh.html').read_text()
    en_home = (SITE / 'landing/index.en.html').read_text()
    files = [line.split()[1] for line in (ROOT / 'changelog/0.1.0/SHA256SUMS').read_text().splitlines()]
    for lang in ['zh', 'en']:
        en = lang == 'en'
        prefix, other = ('en/', '') if en else ('', 'en/')
        labels = ('Home', 'Downloads', 'Docs', 'RFCs') if en else ('首页', '下载', '文档', 'RFC')
        routes = ('', 'download/', 'docs/', 'rfcs/')

        def write(route, title, body, *, layout='document', legacy=None, alternate=None):
            target = out / prefix / route
            if not target.suffix:
                target /= 'index.html'
            target.parent.mkdir(parents=True, exist_ok=True)
            root = os.path.relpath(out, target.parent) + '/'
            header = nav.substitute(root=root, home=root + prefix, other_lang='zh' if en else 'en',
                alternate=root + other + (route if alternate is None else alternate), other_name='中文' if en else 'English',
                links=' '.join(link(root + prefix + path, name) for path, name in zip(routes, labels)),
                release=root + ('en/docs/release/' if en else 'release-0.1.0.html'),
                announcement='SciMate 0.1.0 · Release notes' if en else 'SciMate 0.1.0 · 查看首发说明与适用平台',
                skip='Skip to content' if en else '跳到正文', navigation='Navigation' if en else '主导航', theme='Theme' if en else '主题')
            html = legacy.replace('<!-- site-header -->', header) if legacy else shell.substitute(
                root=root, title=escape(title), lang='en' if en else 'zh-CN', layout=layout, header=header,
                body=body, credits='Credits and license' if en else '署名与许可证')
            target.write_text(html, encoding='utf-8')

        write('', 'Research partner' if en else '科研工作伙伴', en_home, layout='product-home', legacy=None if en else zh_home)
        guide = 'Installation and verification' if en else '安装与校验'
        apps = 'Project applications' if en else '应用中心使用指南'
        docs = [('installation/', guide), ('project-apps/', apps), ('release/', 'Release notes' if en else '发行说明'),
                (('../../' if en else '../') + 'docs/reference/', 'PenguinHarness API reference' if en else 'PenguinHarness API 参考')]
        write('docs/', labels[2], f'<h1>{labels[2]}</h1>' + listing(link(p, t) for p, t in docs))
        platforms = [('macOS · Apple Silicon', 'darwin-arm64'), ('macOS · Intel', 'darwin-x64'),
                     ('Windows · x64', 'win32-x64'), ('Linux · x86-64', 'linux-x86_64')]
        rows = []
        for label, platform in platforms:
            matches = [f for f in files if f.startswith('scimate-desktop-' + platform + '.')]
            if not matches:
                raise ValueError(f'Missing release asset for {platform}')
            rows.append(label + ' · ' + ' / '.join(link(RELEASE + f, f.rsplit('.', 1)[1].upper()) for f in matches))
        source, = [f for f in files if f.endswith('-source.tar.gz')]
        rows += [link(RELEASE + source, 'Independent service source' if en else '独立服务源码'), link(RELEASE + 'SHA256SUMS', 'SHA256SUMS')]
        write('download/', labels[1], f'<h1>SciMate 0.1.0 · {labels[1]}</h1>' + listing(rows) + link('../docs/installation/', guide))
        notes = 'Release notes' if en else '发行说明'
        write('docs/release/', notes, '<h1>SciMate 0.1.0</h1><p>' +
              ('Desktop builds are available for Apple Silicon and Intel Macs, Windows x64 and Linux x86-64. The standalone service ships as a source archive.' if en else '本版提供 Apple Silicon 与 Intel Mac、Windows x64、Linux x86-64 桌面包，以及独立服务源码。') + '</p>' +
              listing([link('../../download/', labels[1]), link(REPO + '/releases/tag/v0.1.0', 'GitHub Release'), link(('../../../' if en else '../../') + 'release-0.1.0.html', '完整中文发行说明')]))
        for slug, title in [('installation', guide), ('project-apps', apps)]:
            source_file = SITE / f'docs/{slug}.en.md' if en else ROOT / f'docs/{slug}.md'
            body = article(source_file.read_text())
            if not en:
                body = body.replace('href="operations.md"', f'href="{REPO}/blob/main/docs/operations.md"').replace('href="project-apps.md"', 'href="../project-apps/"').replace('href="../source/', f'href="{REPO}/blob/main/source/')
            write(f'docs/{slug}/', title, body)
        proposals = []
        for source_file in sorted((ROOT / 'rfcs').glob('SRFC-*.md')):
            if source_file.stem.endswith('.zh'):
                continue
            slug = source_file.stem
            source_file = source_file if en else source_file.with_suffix('.zh.md')
            text = source_file.read_text()
            title = text.splitlines()[0].removeprefix('# ')
            text = re.sub(r'^\[(中文版|English)\]\([^\n]+\)\n', '', text, flags=re.M)
            identifier = '-'.join(slug.split('-', 2)[:2])
            reviews = f'{REPO}/pulls?q=is%3Apr+{identifier}'
            status_link = link(reviews, 'Review history and current status' if en else '查看审阅记录与当前状态')
            write(f'rfcs/{slug}/', title, article(text) + status_link)
            proposals.append(link(slug + '/', title))
        upstream = 'PenguinHarness · PRFC (' + ('upstream originals' if en else '上游原文') + ')'
        write('rfcs/', labels[3], '<h1>SciMate RFC</h1>' + listing(proposals) + link(REPO + '/tree/main/source/rfcs', upstream))
        if not en:
            legacy_pages(write)


def legacy_pages(write):
    template = Template((SITE / 'docs/legacy.html').read_text())
    pages = [('CHANGELOG.md', 'changes.html', '更新日志', 'docs/release/'),
             ('changelog/0.1.0/RELEASE.md', 'release-0.1.0.html', '首发说明', 'docs/release/'),
             ('docs/installation.md', 'installation.html', '安装与首次启动', 'docs/installation/'),
             ('docs/project-apps.md', 'project-apps.html', '应用中心使用指南', 'docs/project-apps/')]
    aliases = {str((ROOT / source).resolve()): route for source, route, _, _ in pages}
    for source, route, title, alternate in pages:
        file = ROOT / source
        def resolve(match):
            href = match[1]
            if href.startswith(('https:', 'http:', '#', '/')):
                return match[0]
            path, _, anchor = href.partition('#')
            destination = (file.parent / path).resolve()
            public = aliases.get(str(destination), REPO + '/blob/main/' + str(destination.relative_to(ROOT)))
            if destination == ROOT / 'README.md':
                public = './'
            return 'href="' + public + ('#' + anchor if anchor else '') + '"'
        body = re.sub(r'href="([^"]+)"', resolve, article(file.read_text())).replace('https://zhuyantech.github.io/scimate-desktop/#desktop', './#desktop')
        write(route, title, '', legacy=template.substitute(title=title, body=body), alternate=alternate)
