import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [release, destination, expectedManifest] = process.argv.slice(2);
assert(release && destination && /^[a-f0-9]{64}$/.test(expectedManifest), 'Provide the reviewed release, destination and manifest SHA-256');
const digest = (algorithm, bytes, encoding = 'hex') => createHash(algorithm).update(bytes).digest(encoding);
const manifest = readFileSync(join(release, 'manifest.json'));
assert.equal(digest('sha256', manifest), expectedManifest, 'Application release manifest differs from the reviewed Actions artifact');
const { schemaVersion, apps, systemApps } = JSON.parse(manifest);
assert.equal(schemaVersion, 1);
assert.equal(apps.length, 1);
assert.equal(apps[0].id, 'research-pm');
assert.equal(systemApps.length, 11);

function checkedArchive(row) {
  assert(/^[a-z][a-z0-9-]+$/.test(row.id));
  assert(/^\d+\.\d+\.\d+$/.test(row.version));
  assert.equal(row.package, `@zhuyan-tech/scimate-app-${row.id}`);
  const archive = `zhuyan-tech-scimate-app-${row.id}-${row.version}.tgz`;
  const from = join(release, 'packages', archive);
  assert.equal(`sha512-${digest('sha512', readFileSync(from), 'base64')}`, row.integrity, archive);
  return { archive, from };
}

const project = apps[0];
const { from } = checkedArchive(project);
const extract = (name) => execFileSync('tar', ['-xOzf', from, `package/${name}`], { maxBuffer: 25 * 1024 * 1024 });
const app = join(destination, 'app-catalog', project.id);
mkdirSync(app, { recursive: true });
const zip = extract('scimate-app.zip');
const archive = `${project.id}-${project.version}.zip`;
writeFileSync(join(app, archive), zip);
writeFileSync(join(app, 'icon.png'), extract('icon.png'));
writeFileSync(join(app, 'catalog.json'), JSON.stringify({ ...project, archive, icon: 'icon.png', sha256: digest('sha256', zip) }));

const system = join(destination, 'system-app-catalog');
mkdirSync(system, { recursive: true });
for (const row of systemApps) {
  const { archive, from } = checkedArchive(row);
  copyFileSync(from, join(system, archive));
  writeFileSync(join(system, `${row.id}-${row.version}.json`), JSON.stringify({ ...row, archive }));
}
console.log(`Reviewed application manifest ${expectedManifest} and all 12 package hashes matched.`);
