"""Build SciMate's landing, guides, proposals and generated API reference as one site."""
import argparse
from pathlib import Path
from runpy import run_path
from shutil import copy2, copytree
from subprocess import run

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path, help='New or empty destination directory')
    destination = parser.parse_args().output.resolve()
    destination.mkdir(parents=True, exist_ok=True)
    if any(destination.iterdir()):
        parser.error('Choose a new or empty destination directory.')
    site = ROOT / 'website'
    copy2(site / 'style.css', destination / 'style.css')
    copytree(site / 'assets', destination / 'assets')
    copy2(ROOT / 'app/brand/web/scimate-128-5495b79c07.png', destination / 'assets/scimate.png')
    for source, name in [('source/LICENSE', 'Apache-2.0.txt'), ('source/THIRD-PARTY-NOTICES.md', 'third-party-notices.txt'), ('NOTICE.md', 'scimate-notice.txt')]:
        copy2(ROOT / source, destination / 'assets' / name)
    copy2(ROOT / 'changelog/0.1.0/SHA256SUMS', destination / 'SHA256SUMS')
    run_path(str(ROOT / 'scripts/product_pages.py'))['build_pages'](destination)
    run(['node', str(ROOT / 'scripts/build-site-reference.mjs'), str(destination)], check=True)


if __name__ == '__main__':
    main()
