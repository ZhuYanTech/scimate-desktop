import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { companyAssets } from './company-assets.mjs';

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(),'company-publish-'));
  const file = join(dir,'fixture.sqlite');
  let db = new DatabaseSync(file);
  t.after(() => { db.close(); rmSync(dir,{recursive:true}); });
  db.exec(`CREATE TABLE org_projects(project_id TEXT PRIMARY KEY, org_id TEXT, ready INTEGER);
    CREATE TABLE organizations(native_host TEXT,org_id TEXT,ready INTEGER);
    INSERT INTO org_projects VALUES ('project','org',1);
    INSERT INTO organizations VALUES ('host','org',1)`);
  const org = {org_id:'org',native_host:'host',ready:1};
  const source = {agent:Buffer.from('agent1'),app:Buffer.from('app1')};
  const agents = new Map();
  const hosts = new Map([['writer',{agentId:'writer'}]]);
  const result = (status,data) => ({status,data});
  async function native(path, method='GET', body) {
    const url = new URL(path,'http://native');
    const [,,,p,area,id,sub,app,action] = url.pathname.split('/');
    const store = p === 'host' ? hosts : agents;
    const marker = url.searchParams.get('publicationKey');
    if (area === 'app-center') return result(200,{shortcuts:[{agentId:'writer',workbenchId:'desk'}]});
    assert.equal(area,'agents');
    if (!id && method === 'GET') return result(200,{agents:[...store.values()]});
    if (!id || id === 'import') {
      const key = body.agentId ?? url.searchParams.get('agentId');
      if (store.has(key)) return result(409,{error:{code:'agent_exists'}});
      const agent = {agentId:key,marker,description:body.description,agent:id ? body : undefined};
      store.set(key,agent);
      return result(201,{agent,mode:'created'});
    }
    if (sub === 'archive') {
      if (marker && store.has(id) && store.get(id).marker !== marker) return result(409,{error:{code:'publication_mismatch'}});
      const data = (p === 'host' && id === 'writer') ? source.agent : store.get(id)?.agent;
      return result(data ? 200 : 404,data);
    }
    if (method === 'DELETE') { store.delete(id); return result(202,{}); }
    const agent = store.get(id);
    assert.equal(sub,'workbenches');
    if (action === 'archive') {
      const data = p === 'host' ? source.app : agent?.app;
      return result(data ? 200 : 404,data);
    }
    if (app === 'archive') {
      if (agent.app && !body.overwrite) return result(409,{error:{code:'workbench_exists'}});
      const bytes = Buffer.from(body.dataBase64,'base64');
      if (agent.rejectVersion === bytes.toString()) return result(503,{});
      agent.app = bytes;
      agent.error = agent.app.toString() === 'broken' ? 'load failed' : null;
      return result(201,{workbench:{id:'desk',error:agent.error}});
    }
    return result(200,{workbenches:agent?.app ? [{id:'desk',error:agent.error}] : []});
  }
  let api;
  const route = (path,method) => api.route({method},new URL(path,'http://gateway'),path);
  const start = async () => {
    db.close();
    db = new DatabaseSync(file);
    api = companyAssets({db,systemRpc:native,rpc:(_, ...args)=>native(...args),getOrg:()=>org,
      getProject:id=>id==='project' ? {ready:1} : undefined,
      projectsFor:async()=>result(200,{projects:[{projectId:'host',role:'owner'},{projectId:'project',orgId:'org'}]})});
    await api.migrate();
    return (kind,method='PUT') => {
      const path = `/api/organizations/org/resources/project/${kind}/writer${kind==='app' ? '/desk' : ''}`;
      return route(path,method);
    };
  };
  return {get db() { return db; },agents,hosts,source,start,route,
    canUseAgent: (project, agent) => api.canUseAgent(project, agent)};
}

test('failed app reload or SQLite write restores the live source in place',async t => {
  const f = fixture(t);
  const grant = await f.start();
  const id = (await grant('app')).data.runtimeAgent;
  const runtime = f.agents.get(id);
  runtime.privateData = 'saved';
  f.source.app = Buffer.from('broken');
  assert.equal((await grant('app')).status,409);
  assert.equal(runtime.app.toString(),'app1');
  assert.equal(runtime.error,null);
  f.source.app = Buffer.from('app2');
  f.db.exec("CREATE TRIGGER interrupt BEFORE INSERT ON company_grants BEGIN SELECT RAISE(ABORT,'interrupt'); END");
  await assert.rejects(grant('app'),/interrupt/);
  assert.equal(runtime.app.toString(),'app1');
  assert.equal(runtime.privateData,'saved');
  assert.equal(await f.route(`/api/projects/project/agents/${id}/workbenches/desk/api/run`,'POST'),undefined);
});

test('an interrupted rollback keeps the app closed until restart restores the committed revision',async t => {
  const f = fixture(t);
  const grant = await f.start();
  const id = (await grant('app')).data.runtimeAgent;
  const runtime = f.agents.get(id);
  runtime.rejectVersion = 'app1';
  f.source.app = Buffer.from('broken');
  await assert.rejects(grant('app'),/等待恢复/);
  const path = `/api/projects/project/agents/${id}/workbenches/desk/api/run`;
  assert.equal((await f.route(path,'POST')).status,403);
  delete runtime.rejectVersion;
  await f.start();
  assert.equal(runtime.app.toString(),'app1');
  assert.equal(await f.route(path,'POST'),undefined);
});

test('old deployment rows keep app data and move migrated agents off private state',async t => {
  const f = fixture(t);
  f.agents.set('writer',{agentId:'writer',agent:Buffer.from('private agent')});
  const oldApp = {agentId:'org_app_legacy',app:Buffer.from('old'),privateData:'saved'};
  f.agents.set(oldApp.agentId,oldApp);
  f.db.exec(`CREATE TABLE company_deployments(project_id TEXT,kind TEXT,resource_id TEXT,runtime_agent TEXT,PRIMARY KEY(project_id,kind,resource_id));
    CREATE TABLE company_agent_migrations(project_id TEXT,source_id TEXT,company_id TEXT,PRIMARY KEY(project_id,source_id));
    INSERT INTO company_agent_migrations VALUES ('project','writer','writer');
    INSERT INTO company_deployments VALUES ('project','agent','writer','writer'),('project','app','writer/desk','org_app_legacy');`);
  const grant = await f.start();
  assert.notEqual((await grant('agent')).data.runtimeAgent,'writer');
  assert.equal(f.agents.get('writer').agent.toString(),'private agent');
  assert.equal((await grant('app')).data.runtimeAgent,oldApp.agentId);
  assert.equal(oldApp.app.toString(),'app1');
  assert.equal(oldApp.privateData,'saved');
});

test('source deletion revokes both runtime routes and prevents reuse after recreation',async t => {
  const f = fixture(t);
  const grant = await f.start();
  const agent = (await grant('agent')).data.runtimeAgent;
  const app = (await grant('app')).data.runtimeAgent;
  const authorizations = `/api/projects/project/agents/${agent}/plugins/project-app-authorizations`;
  assert.equal(await f.route(authorizations,'GET'),undefined);
  assert.equal(f.canUseAgent('project',agent),true);
  assert.equal(f.canUseAgent('project',app),false);
  assert.equal((await f.route('/api/projects/host/agents/writer','DELETE')).status,202);
  assert.equal((await f.route(`/api/projects/project/agents/${agent}/sessions`,'POST')).status,403);
  assert.equal((await f.route(authorizations,'GET')).status,403);
  assert.equal(f.canUseAgent('project',agent),false);
  assert.equal((await f.route(`/api/projects/project/agents/${app}/workbenches/desk/api/run`,'POST')).status,403);
  f.hosts.set('writer',{agentId:'writer'});
  assert.notEqual((await grant('agent')).data.runtimeAgent,agent);
  assert.notEqual((await grant('app')).data.runtimeAgent,app);
});

test('migration resumes after SQLite failure without adopting a same-name organization agent',async t => {
  const f = fixture(t);
  await f.start();
  f.agents.set('writer',{agentId:'writer',agent:Buffer.from('project config')});
  f.db.exec("CREATE TRIGGER interrupt BEFORE INSERT ON company_agent_migrations BEGIN SELECT RAISE(ABORT,'interrupt'); END");
  await assert.rejects(f.start(),/interrupt/);
  assert.equal(f.hosts.size,2);
  f.db.exec('DROP TRIGGER interrupt');
  await f.start();
  const row = f.db.prepare('SELECT * FROM company_agent_migrations').get();
  assert.notEqual(row.company_id,'writer');
  assert.equal(f.hosts.size,2);
  assert.deepEqual(f.hosts.get(row.company_id).agent,f.agents.get('writer').agent);
});

for (const kind of ['agent','app']) {
  test(`${kind} resumes a native import after grant transaction abort`,async t => {
    const f = fixture(t);
    const grant = await f.start();
    f.db.exec("CREATE TRIGGER interrupt BEFORE INSERT ON company_grants BEGIN SELECT RAISE(ABORT,'interrupt'); END");
    await assert.rejects(grant(kind),/interrupt/);
    assert.equal(f.agents.size,1);
    f.db.exec('DROP TRIGGER interrupt');
    const retry = await f.start();
    assert.equal((await retry(kind)).status,200);
    assert.equal(f.agents.size,1);
  });
  test(`${kind} refuses an unrelated replacement even with identical published bytes`,async t => {
    const f = fixture(t);
    const grant = await f.start();
    f.db.exec("CREATE TRIGGER interrupt BEFORE INSERT ON company_grants BEGIN SELECT RAISE(ABORT,'interrupt'); END");
    await assert.rejects(grant(kind),/interrupt/);
    const [id,copy] = [...f.agents.entries()][0];
    delete copy.description;
    delete copy.marker;
    copy.privateData = 'private';
    f.db.exec('DROP TRIGGER interrupt');
    const retry = await f.start();
    let reply = await retry(kind);
    if (reply.status === 409) reply = await retry(kind);
    assert.equal(reply.status,200);
    assert.notEqual(reply.data.runtimeAgent,id);
    assert.equal(copy.privateData,'private');
  });
  test(`${kind} serializes simultaneous grants to the same target`,async t => {
    const f = fixture(t);
    const grant = await f.start();
    const both = await Promise.all([grant(kind),grant(kind)]);
    assert.deepEqual(both.map(res=>res.status).sort(),[200,409]);
    assert.equal(f.agents.size,1);
  });
  test(`${kind} publishes current source on grant and regrant`,async t => {
    const f = fixture(t);
    const grant = await f.start();
    let id = (await grant(kind)).data.runtimeAgent;
    const original = f.agents.get(id);
    original.privateData = 'project data';
    for (const version of [2,3]) {
      f.source[kind] = Buffer.from(`${kind}${version}`);
      assert.notDeepEqual(f.agents.get(id)[kind],f.source[kind]);
      if (version === 3) await grant(kind,'DELETE');
      const reply = await grant(kind);
      assert.equal(reply.status,200);
      id = reply.data.runtimeAgent;
      assert.deepEqual(f.agents.get(id)[kind],f.source[kind]);
      if (kind === 'app') assert.equal(f.agents.get(id),original);
      else assert.deepEqual(original.agent,Buffer.from('agent1'));
      assert.equal(original.privateData,'project data');
      assert.equal((await grant(kind)).data.runtimeAgent,id);
    }
  });
}
