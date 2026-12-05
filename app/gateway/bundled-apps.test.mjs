import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { projectApps } from './bundled-apps.mjs';
import { hierarchyHttpPath } from './organizations.mjs';

test('project owner controls installation; membership, current install and in-flight requests gate the handler', async t => {
  const root = mkdtempSync(join(tmpdir(), 'project-apps-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  let db;
  t.after(() => db.close());
  let finishRequest;
  const catalog = [{
    id: 'sample', title: 'Sample', titleZh: '示例',
    async handle({ path, projectId, dataDir }) {
      if (path === '/wait') await new Promise(resolve => { finishRequest = resolve; });
      if (path === '/save') writeFileSync(join(dataDir, 'record'), projectId);
      return { status: 200, data: readFileSync(join(dataDir, 'record'), 'utf8') };
    },
  }];
  let createdAt = 'first';
  const projectsFor = async req => req.user === 'anonymous' ? { status: 401 } : {
    status: 200, data: {projects: [{projectId: 'lab', role: req.user, createdAt}]},
  };
  function start() {
    db = new DatabaseSync(join(root, 'state.sqlite'));
    return projectApps({ db, root, projectsFor, catalog });
  }
  let handler = start();
  const base = '/api/projects/lab/bundled-apps';
  const call = (user, method, suffix, project = 'lab') => {
    const url = new URL(base.replace('/lab/', '/' + project + '/') + suffix, 'http://localhost');
    return handler({ user, method, headers: {} }, url, url.pathname);
  };
  assert(hierarchyHttpPath(base + '/sample/api/read'));
  assert(hierarchyHttpPath('/server/remote' + base));
  assert.equal((await call('anonymous','GET','')).status,401);
  assert.equal((await call('member','GET','/sample/api/read')).status,404);
  assert.equal((await call('owner','PUT','/unknown')).status,404);
  assert.deepEqual((await call('member','GET','')).data.apps,[]);
  assert.equal((await call('member','PUT','/sample')).status,403);
  for (let i = 0; i < 2; i++) assert.equal((await call('owner','PUT','/sample')).data.installed,true);
  assert.equal((await call('member','POST','/sample/api/save')).data,'lab');
  assert.equal((await call('member','DELETE','/sample')).status,403);
  assert.equal((await call('owner','GET','/sample/api/read','other')).status,404);
  const pending = call('member','GET','/sample/api/wait');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal((await call('owner','DELETE','/sample')).status,409);
  finishRequest();
  await pending;
  db.close();
  handler = start();
  assert.equal((await call('member','GET','/sample/api/read')).data,'lab');
  for (let i = 0; i < 2; i++) assert.equal((await call('owner','DELETE','/sample')).data.installed,false);
  assert.equal((await call('member','GET','/sample')).status,404);
  assert.equal((await call('owner','POST','/sample/api/save')).status,404);
  db.close();
  handler = start();
  assert.equal((await call('owner','GET','')).data.apps[0].installed,false);
  await call('owner','PUT','/sample');
  assert.equal((await call('member','GET','/sample/api/read')).data,'lab');
  createdAt = 'new project with reused ID';
  assert.equal((await call('owner','GET','/sample/api/read')).status,404);
});
