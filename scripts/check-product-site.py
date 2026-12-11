"""Check the built site as a reader following links from a project subpath."""
from argparse import ArgumentParser
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit


class Document(HTMLParser):
    def __init__(self, file):
        super().__init__()
        self.ids = set()
        self.urls = []
        self.feed(file.read_text(encoding='utf-8'))

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if attrs.get('id'):
            self.ids.add(attrs['id'])
        self.urls.extend(attrs[key] for key in ('href', 'src') if attrs.get(key))
        self.urls.extend(item.split()[0] for item in attrs.get('srcset', '').split(',') if item.strip())


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    root = parser.parse_args().output.resolve()
    pages = {file: Document(file) for file in root.rglob('*.html')}
    required = ['index.html', 'installation.html', 'project-apps.html', 'changes.html', 'release-0.1.0.html', 'docs/reference/index.html']
    for prefix in ('', 'en/'):
        required.extend(prefix + route + 'index.html' for route in ('', 'docs/', 'download/', 'rfcs/'))
    errors = [f'Missing {route}' for route in required if root / route not in pages]
    for file, doc in pages.items():
        for url in doc.urls:
            parsed = urlsplit(url)
            if parsed.scheme or parsed.netloc:
                continue
            path = unquote(parsed.path)
            target = (file.parent / path).resolve() if path else file
            if target.is_dir():
                target /= 'index.html'
            if root not in target.parents or not target.is_file():
                errors.append(f'{file.relative_to(root)} → {url}')
            elif parsed.fragment and target in pages and unquote(parsed.fragment) not in pages[target].ids:
                errors.append(f'{file.relative_to(root)} → missing anchor {url}')
    assets = {line.split()[1] for line in (root / 'SHA256SUMS').read_text().splitlines()} | {'SHA256SUMS'}
    base = 'https://github.com/ZhuYanTech/scimate-desktop/releases/download/v0.1.0/'
    for prefix in ('', 'en/'):
        urls = pages[root / prefix / 'download/index.html'].urls
        if {url[len(base):] for url in urls if url.startswith(base)} != assets:
            errors.append(f'{prefix}download/ does not match the release manifest')
    if errors:
        raise SystemExit('\n'.join(sorted(set(errors))))
    print(f'{len(pages)} HTML pages checked, both download indexes match {len(assets)} release files.')


if __name__ == '__main__':
    main()
