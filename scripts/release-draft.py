#!/usr/bin/env python3
"""Freeze candidate evidence and assemble a local review directory. Never publish."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile

REPO = 'ZhuYanTech/scimate-desktop'
TARGETS = {'darwin-arm64': ('dmg', 'zip'), 'darwin-x64': ('dmg', 'zip'),
           'win32-x64': ('exe',), 'linux-x86_64': ('AppImage',)}


def check(ok, message):
    if not ok:
        raise ValueError(message)


def gh(route):
    return json.loads(subprocess.check_output(['gh', 'api', f'repos/{REPO}/{route}']))


def tree(commit, version):
    check(re.fullmatch(r'[a-f0-9]{40}', commit), 'Supply the full audited commit SHA')
    check(re.fullmatch(r'(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)', version), 'Expected a product version')
    package = json.loads(subprocess.check_output(['git', 'show', f'{commit}:package.json']))
    check(package['name'] == 'zhuyan-scimate' and package['version'] == version, 'Source version mismatch')
    return subprocess.check_output(['git', 'rev-parse', f'{commit}^{{tree}}'], text=True).strip()


def rehearsal(job_id, target, version):
    log = subprocess.check_output(['gh', 'api', '--allow-escape-sequences',
                                   f'repos/{REPO}/actions/jobs/{job_id}/logs'], text=True)

    def results(marker):
        return [json.loads(line.split(marker, 1)[1]) for line in log.splitlines() if marker + '{' in line]

    openings = results('DESKTOP-SMOKE-RESULT ')
    check(len(openings) == 2 and all(row['version'] == version and row['embedded'] and
          row['session']['via'] == 'desktop' and row['session']['status'] == 200 for row in openings),
          f'Standard installer did not open twice at version {version}: {target}')
    fixture_log = log.partition('NPM-INPUT {')[2].partition('NPM-UPGRADE-PASS {')[0]
    starting = re.findall(r'\[shell\] Zhuyan SciMate ([0-9.]+) starting \(Electron ', fixture_log)
    check(starting and all(v == version for v in starting), f'Unexpected update fixture base version: {target}')
    updated, = results('NPM-UPGRADE-PASS ')
    expected_target = target.replace('x86_64', 'x64')
    check(updated['platform'] + '-' + updated['arch'] == expected_target and updated['installIdPreserved'] and
          updated['shards'] > 0 and updated['oldServerPid'] != updated['newServerPid'] and
          tuple(map(int, updated['version'].split('.'))) > tuple(map(int, version.split('.'))),
          f'Isolated update did not install a newer version: {target}')
    return {'installed': version, 'updated': updated['version'], 'shards': updated['shards']}


def freeze(version, commit, run_id):
    git_tree = tree(commit, version)
    run = gh(f'actions/runs/{run_id}')
    check(run['head_repository']['full_name'] == REPO and run['head_sha'] == commit and
          run['path'] == '.github/workflows/scimate-desktop-build.yml' and
          run['event'] == 'workflow_dispatch' and run['conclusion'] == 'success', 'Candidate run mismatch')
    jobs = gh(f'actions/runs/{run_id}/attempts/{run["run_attempt"]}/jobs?per_page=100')['jobs']
    artifacts = gh(f'actions/runs/{run_id}/artifacts?per_page=100')['artifacts']
    locks = []
    for target in TARGETS:
        members = [a for a in artifacts if a['name'] == 'candidate-' + target]
        check(len(members) == 1 and not members[0]['expired'], f'Missing or expired candidate for {target}')
        a = members[0]
        job, = [j for j in jobs if j['name'].startswith('installer (') and f', {target},' in j['name']]
        passed = {s['name'] for s in job['steps'] if s['conclusion'] == 'success'}
        check(job['conclusion'] == 'success' and {'Retain candidate installer',
              'Install and start the candidate with an isolated profile',
              'Exercise the desktop updater over npm on loopback'} <= passed, f'Incomplete rehearsal for {target}')
        check(a['workflow_run']['head_sha'] == commit and re.fullmatch(r'sha256:[a-f0-9]{64}', a['digest']),
              f'Artifact provenance mismatch for {target}')
        locks.append(dict(target=target, id=a['id'], bytes=a['size_in_bytes'], sha256=a['digest'][7:],
                          job=job['id'], expires=a['expires_at'], rehearsal=rehearsal(job['id'], target, version)))
    return dict(version=version, commit=commit, tree=git_tree, repository=REPO, run=run_id,
                attempt=run['run_attempt'], archives=locks)


def digest(path):
    result = hashlib.sha256()
    with path.open('rb') as stream:
        for block in iter(lambda: stream.read(2**20), b''):
            result.update(block)
    return result.hexdigest()


def verify(path, lock):
    check(path.stat().st_size == lock['bytes'] and digest(path) == lock['sha256'], f'Archive mismatch: {path}')


def archive(lock, cache, download):
    key = lock['id']
    check(type(key) is int and key > 0, 'Invalid artifact ID')
    path = cache / str(key) / 'archive.zip'
    if not path.exists() and download:
        path.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(dir=path.parent) as part:
            subprocess.run(['gh', 'api', f'repos/{REPO}/actions/artifacts/{key}/zip'], stdout=part, check=True)
            part.flush()
            verify(Path(part.name), lock)
            os.link(part.name, path)
    else:
        verify(path, lock)
    return path


def source_archive(commit, version, path):
    with tempfile.TemporaryFile() as tar, path.open('xb') as out:
        subprocess.run(['git', '-c', 'tar.umask=0022', 'archive', '--format=tar',
                        f'--prefix=scimate-{version}/', commit], stdout=tar, check=True)
        tar.seek(0)
        subprocess.run(['gzip', '-n', '-6'], stdin=tar, stdout=out, check=True)


def prepare(args):
    directory = args.record.parent
    record = json.loads(args.record.read_text())
    version, commit = record['version'], record['commit']
    check(record['repository'] == REPO and record['tree'] == tree(commit, version), 'Source mismatch')
    targets = [a['target'] for a in record['archives']]
    check(sorted(targets) == sorted(TARGETS), 'Require one archive for each desktop target')
    check(not args.output.exists(), 'Choose a new output directory')
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='.review-', dir=args.output.parent) as scratch:
        stage = Path(scratch) / 'review'
        assets = stage / 'assets'
        assets.mkdir(parents=True)
        for lock in record['archives']:
            target = lock['target']
            path = archive(lock, args.cache, args.download)
            with zipfile.ZipFile(path) as contents:
                expected = [f'scimate-desktop-{target}.{ext}' for ext in TARGETS[target]]
                check(sorted(contents.namelist()) == sorted(expected), f'Unexpected ZIP contents: {target}')
                for name in expected:
                    with contents.open(name) as member, (assets / name).open('xb') as out:
                        shutil.copyfileobj(member, out)
        source_archive(commit, version, assets / f'scimate-{version}-source.tar.gz')
        sums = ''.join(f'{digest(path)}  {path.name}\n' for path in sorted(assets.iterdir()))
        pinned = directory / 'SHA256SUMS'
        if pinned.is_file():
            check(sums == pinned.read_text(), 'Payload SHA256SUMS differ from the reviewed file')
        (stage / 'SHA256SUMS').write_text(sums)
        shutil.copyfile(directory / 'RELEASE.md', stage / 'RELEASE.md')
        shutil.copyfile(args.record, stage / 'candidate.json')
        stage.rename(args.output)
    print(args.output.resolve())


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    sub = cli.add_subparsers(dest='command', required=True)
    capture = sub.add_parser('freeze', help='Print metadata for a successful four-platform candidate workflow')
    capture.add_argument('version')
    capture.add_argument('commit')
    capture.add_argument('run', type=int)
    build = sub.add_parser('prepare', help='Verify cached Actions ZIPs and build a new local directory')
    build.add_argument('record', type=Path)
    build.add_argument('cache', type=Path)
    build.add_argument('output', type=Path)
    build.add_argument('--download', action='store_true', help='Download missing archives using read-only GitHub API requests')
    args = cli.parse_args()
    if args.command == 'freeze':
        print(json.dumps(freeze(args.version, args.commit, args.run), indent=2))
    else:
        prepare(args)


if __name__ == '__main__':
    try:
        main()
    except (OSError, ValueError, subprocess.CalledProcessError, zipfile.BadZipFile) as error:
        sys.exit(str(error))
