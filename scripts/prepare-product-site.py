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
    # Tables need a focusable scrolling region on narrow displays.
    body = body.replace('<table>', '<div class="table-wrap" role="region" aria-label="桌面候选下载" tabindex="0"><table>').replace('</table>', '</table></div>')
    return template.substitute(title=title, body=body)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path, help='New or empty destination directory')
    destination = parser.parse_args().output.resolve()
    destination.mkdir(parents=True, exist_ok=True)
    if any(destination.iterdir()):
        parser.error('Choose a new or empty destination directory.')
    for name in ('index.html', 'style.css'):
        copy2(ROOT / 'website' / name, destination / name)
    copytree(ROOT / 'website/assets', destination / 'assets')
    copy2(RELEASE / 'SHA256SUMS', destination / 'SHA256SUMS')
    template = Template((ROOT / 'website/document.html').read_text(encoding='utf-8'))
    documents = [
        (ROOT / 'CHANGELOG.md', 'changes.html', '更新日志', {
            'README.md': REPOSITORY, 'website/README.md': './',
            'changelog/0.1.0/RELEASE.md': 'release-0.1.0.html',
        }),
        (RELEASE / 'RELEASE.md', 'release-0.1.0.html', '首发候选', {}),
    ]
    for source, filename, title, links in documents:
        (destination / filename).write_text(render(source, template, title, links), encoding='utf-8')


if __name__ == '__main__':
    main()
