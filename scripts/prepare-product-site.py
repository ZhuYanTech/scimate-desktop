"""Assemble the public site, rendering the same release notes used by the repository."""
import argparse
from pathlib import Path
from shutil import copy2, copytree
from string import Template

import markdown

ROOT = Path(__file__).resolve().parents[1]
RELEASE = ROOT / 'changelog/0.1.0'
REPOSITORY = 'https://github.com/ZhuYanTech/scimate-desktop'


def render(source, template, title, links):
    body = markdown.markdown(source.read_text(encoding='utf-8'), extensions=['tables', 'fenced_code'])
    for original, destination in links.items():
        body = body.replace(f'href="{original}"', f'href="{destination}"')
    # Wide code blocks and tables need keyboard scrolling on narrow displays.
    body = body.replace('<pre>', '<pre tabindex="0">')
    body = body.replace('<table>', '<div class="table-wrap" role="region" aria-label="可横向滚动的表格" tabindex="0"><table>').replace('</table>', '</table></div>')
    return template.substitute(title=title, body=body)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path, help='New or empty destination directory')
    destination = parser.parse_args().output.resolve()
    destination.mkdir(parents=True, exist_ok=True)
    if any(destination.iterdir()):
        parser.error('Choose a new or empty destination directory.')
    site = ROOT / 'website'
    header = (site / 'header.html').read_text(encoding='utf-8')
    home = (site / 'index.html').read_text(encoding='utf-8').replace('<!-- site-header -->', header)
    (destination / 'index.html').write_text(home, encoding='utf-8')
    copy2(site / 'style.css', destination / 'style.css')
    copytree(site / 'assets', destination / 'assets')
    copy2(ROOT / 'source/LICENSE', destination / 'assets/Apache-2.0.txt')
    copy2(RELEASE / 'SHA256SUMS', destination / 'SHA256SUMS')
    template = Template((site / 'document.html').read_text(encoding='utf-8').replace('<!-- site-header -->', header))
    documents = [
        (ROOT / 'CHANGELOG.md', 'changes.html', '更新日志', {
            'README.md': REPOSITORY, 'docs/installation.md': 'installation.html',
            'docs/project-apps.md': 'project-apps.html', 'changelog/0.1.0/RELEASE.md': 'release-0.1.0.html',
        }),
        (RELEASE / 'RELEASE.md', 'release-0.1.0.html', '首发说明', {
            '../../docs/installation.md': 'installation.html', '../../docs/project-apps.md': 'project-apps.html',
            'VERIFICATION.md': f'{REPOSITORY}/blob/main/changelog/0.1.0/VERIFICATION.md',
        }),
        (ROOT / 'docs/installation.md', 'installation.html', '安装与首次启动', {
            'operations.md': f'{REPOSITORY}/blob/main/docs/operations.md', 'project-apps.md': 'project-apps.html',
            'https://zhuyantech.github.io/scimate-desktop/#desktop': './#desktop',
        }),
        (ROOT / 'docs/project-apps.md', 'project-apps.html', '应用中心使用指南', {
            f'../source/packages/docs/content/{name}.zh.md': f'{REPOSITORY}/blob/main/source/packages/docs/content/{name}.zh.md'
            for name in ('self-improvement', 'self-evolution-workbench')
        }),
    ]
    for source, filename, title, links in documents:
        (destination / filename).write_text(render(source, template, title, links), encoding='utf-8')


if __name__ == '__main__':
    main()
