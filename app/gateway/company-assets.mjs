import { createHash, randomBytes } from 'node:crypto';

const idPattern = /^[a-z0-9][a-z0-9_-]{0,95}$/i;
const projectApi = id => `/api/projects/${encodeURIComponent(id)}`;
const agentApi = (project, agent) => `${projectApi(project)}/agents/${encodeURIComponent(agent)}`;
const assetKey = ({ agentId, workbenchId }) => `${agentId}/${workbenchId}`;
const runtimeId = type => `org_${type}_${randomBytes(16).toString('hex')}`;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const mismatch = () => error(409, 'publication_mismatch', '无法验证原生发布副本。');
const busy = () => error(409, 'resource_busy', '资源正在发布或删除，请稍后重试。');
const appPath = (project, agent, app) => `${agentApi(project,agent)}/workbenches/${encodeURIComponent(app)}`;
const appArchive = (project,agent,app) => `${appPath(project,agent,app)}/archive?publication=1`;
const byResource = 'project_id=? AND kind=? AND resource_id=?';
const ok = data => ({status:200, data});
const error = (status, code, message) => ({status, data:{error:{code,message}}});
const forbidden = () => error(403, 'resource_read_only', '项目只可使用组织已授权的资源。');
const missing = () => error(404, 'not_found', '资源不存在或无权访问。');
const agentOptions = '?publication=1&skills=1&hooks=0&memory=0&workbenches=0&workbenchData=0&schedules=0&traces=none';
const isRead = method => method === 'GET' || method === 'HEAD';

export function assetHttpPath(path) {
  const local = path.replace(/^\/server\/[^/]+(?=\/api\/)/, '');
  return /^\/api\/(?:organizations\/[^/]+\/resources(?:\/|$)|projects\/[^/]+\/(?:agents|app-center)(?:\/|$)|sessions\/[^/]+\/(?:tasks|steer|retry|retry-now|fork|compact|switch-model|goal|subagents\/[^/]+\/message)(?:\/|$)|amsp\/v1\/agents\/)/.test(local);
}

export function companyAssets({db, rpc, systemRpc, getOrg, getProject, projectsFor}) {
  const changing = new Map();
  const deleting = new Set();
  const pending = key => db.prepare(`SELECT * FROM company_publications WHERE ${byResource}`).get(...key);
  const forget = key => db.prepare(`DELETE FROM company_publications WHERE ${byResource}`).run(...key);
  function transaction(write) {
    db.exec('BEGIN IMMEDIATE');
    try { write(); db.exec('COMMIT'); }
    catch (cause) { db.exec('ROLLBACK'); throw cause; }
  }
  function reserve(key, id, revision, marker = null, backup = null) {
    db.prepare('INSERT OR REPLACE INTO company_publications VALUES (?,?,?,?,?,?,?)').run(...key,id,revision,marker,backup);
    return pending(key);
  }
  const readyProjects = () => db.prepare('SELECT * FROM org_projects WHERE ready=1').all();
  const grants = id => db.prepare('SELECT * FROM company_grants WHERE project_id=?').all(id);
  const validAgent = (p, agent) => grants(p).some(row => row.kind === 'agent' && row.runtime_agent === agent);
  const canUseAgent = (project, agent) => {
    const entry = getProject(project);
    return !entry || !!entry.ready && validAgent(project, agent);
  };
  const validApp = (p, agent, app) => grants(p).some(row => row.kind === 'app' && row.runtime_agent === agent && row.resource_id.endsWith(`/${app}`)
    && !db.prepare(`SELECT 1 FROM company_publications WHERE ${byResource} AND backup IS NOT NULL`).get(p,'app',row.resource_id));
  const listAgents = project => systemRpc(`${projectApi(project)}/agents`);
  const exportAgent = (project, agent, marker) => systemRpc(`${agentApi(project,agent)}/archive${agentOptions}${marker ? `&publicationKey=${marker}` : ''}`);
  const importAgent = (project, agent, archive, marker) => systemRpc(`${projectApi(project)}/agents/import?agentId=${encodeURIComponent(agent)}&publicationKey=${marker}`, 'POST', archive);

  async function migrate() {
    db.exec(`CREATE TABLE IF NOT EXISTS company_grants (
      project_id TEXT NOT NULL REFERENCES org_projects(project_id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK(kind IN ('agent','app')), resource_id TEXT NOT NULL,
      runtime_agent TEXT NOT NULL, PRIMARY KEY(project_id,kind,resource_id)
    );
    CREATE TABLE IF NOT EXISTS company_agent_migrations (
      project_id TEXT NOT NULL REFERENCES org_projects(project_id) ON DELETE CASCADE,
      source_id TEXT NOT NULL, company_id TEXT NOT NULL, PRIMARY KEY(project_id,source_id)
    );
    CREATE TABLE IF NOT EXISTS company_deployments (
      project_id TEXT NOT NULL REFERENCES org_projects(project_id) ON DELETE CASCADE,
      kind TEXT NOT NULL, resource_id TEXT NOT NULL, runtime_agent TEXT NOT NULL,
      PRIMARY KEY(project_id,kind,resource_id)
    );
    CREATE TABLE IF NOT EXISTS company_publications (
      project_id TEXT NOT NULL REFERENCES org_projects(project_id) ON DELETE CASCADE,
      kind TEXT NOT NULL, resource_id TEXT NOT NULL, runtime_agent TEXT NOT NULL,
      revision TEXT NOT NULL, marker TEXT, backup BLOB, PRIMARY KEY(project_id,kind,resource_id)
    );`);
    for (const column of ['revision','marker']) {
      if (!db.prepare('PRAGMA table_info(company_deployments)').all().some(row => row.name === column)) {
        db.exec(`ALTER TABLE company_deployments ADD COLUMN ${column} TEXT`);
      }
    }
    for (const row of db.prepare('SELECT * FROM company_publications WHERE backup IS NOT NULL').all()) {
      try {
        const result = await restoreApp(row);
        if (result.status !== 200) console.error(`工作台 ${row.project_id}/${row.resource_id} 等待恢复（${result.status}）。`);
      } catch (cause) { console.error(`工作台 ${row.project_id}/${row.resource_id} 等待恢复。`, cause); }
    }
    for (const project of readyProjects()) {
      const org = getOrg(project.org_id);
      if (!org?.ready) continue;
      const listing = await listAgents(project.project_id);
      if (listing.status !== 200) throw new Error(`无法迁移项目 ${project.project_id} 的智能体。`);
      for (const agent of listing.data.agents) {
        const id = agent.agentId;
        if (agent.system || id === 'default_agent' || id.startsWith('org_agent_') || id.startsWith('org_app_')) continue;
        if (db.prepare('SELECT 1 FROM company_agent_migrations WHERE project_id=? AND source_id=?').get(project.project_id,id)) continue;
        const company = await listAgents(org.native_host);
        if (company.status !== 200) throw new Error('无法读取组织智能体。');
        const key = [project.project_id,'migration',id];
        const archive = await exportAgent(project.project_id,id);
        if (archive.status !== 200) throw new Error(`无法导出待迁移智能体 ${id}。`);
        const preferred = company.data.agents.some(item => item.agentId === id) ? runtimeId('migrated') : id;
        const result = await publishAgent(key,org.native_host,archive.data,preferred);
        if (result.status !== 200) throw new Error(`无法导入待迁移智能体 ${id}（${result.status}）。`);
        const name = result.data;
        transaction(() => {
          db.prepare('INSERT INTO company_agent_migrations VALUES (?,?,?)').run(project.project_id,id,name);
          db.prepare('INSERT INTO company_deployments(project_id,kind,resource_id,runtime_agent) VALUES (?,\'agent\',?,?)').run(project.project_id,name,id);
          db.prepare('INSERT INTO company_grants VALUES (?,\'agent\',?,?)').run(project.project_id,name,id);
          forget(key);
        });
      }
    }
  }

  async function authority(req, org) {
    if (!org?.ready) return missing();
    const projects = await projectsFor(req);
    if (projects.status !== 200) return projects;
    const host = projects.data.projects.find(item => item.projectId === org.native_host);
    if (!host) return missing();
    if (host.role !== 'owner') return error(403, 'forbidden', '只有组织管理员可以配置资源授权。');
    return projects;
  }

  async function catalog(req, org, projects) {
    const [agentResponse, appResponse] = await Promise.all([
      rpc(req, `${projectApi(org.native_host)}/agents`), rpc(req, `${projectApi(org.native_host)}/app-center`),
    ]);
    if (agentResponse.status !== 200) return agentResponse;
    if (appResponse.status !== 200) return appResponse;
    const entries = projects.data.projects.filter(item => item.orgId === org.org_id);
    return ok({ agents:agentResponse.data.agents.filter(item => !item.system), apps:appResponse.data.shortcuts,
      projects:entries, grants:entries.flatMap(item => grants(item.projectId)) });
  }

  async function publishAgent(key, project, bytes, preferred) {
    const revision = digest(bytes);
    let row = pending(key);
    if (row?.revision === revision) {
      const copy = await exportAgent(project,row.runtime_agent,row.marker);
      if (copy.status === 200 && digest(copy.data) === revision) return ok(row.runtime_agent);
      if (copy.status === 404) preferred = row.runtime_agent;
      else if (copy.status === 200 || copy.data?.error?.code === 'publication_mismatch') preferred = runtimeId(key[1] === 'migration' ? 'migrated' : 'agent');
      else return copy;
    }
    row = reserve(key,preferred,revision,randomBytes(24).toString('hex'));
    const result = await importAgent(project,row.runtime_agent,bytes,row.marker);
    if (result.status !== 201) {
      if (result.status === 409) forget(key);
      return result;
    }
    if (result.data.agent?.agentId !== row.runtime_agent || result.data.mode !== 'created') return mismatch();
    const copy = await exportAgent(project,row.runtime_agent,row.marker);
    return copy.status !== 200 ? copy : digest(copy.data) === revision ? ok(row.runtime_agent) : mismatch();
  }

  async function installApp(project,id,app,bytes,overwrite) {
    const result = await systemRpc(`${agentApi(project,id)}/workbenches/archive`, 'POST',
      {dataBase64:Buffer.from(bytes).toString('base64'),overwrite});
    if (result.status !== 201) return result;
    if (result.data.workbench?.id !== app || result.data.workbench.error) return mismatch();
    return ok(id);
  }

  async function checkApp(project,id,app,revision) {
    const copy = await systemRpc(appArchive(project,id,app));
    if (copy.status !== 200) return copy;
    if (digest(copy.data) !== revision) return mismatch();
    const info = await systemRpc(`${agentApi(project,id)}/workbenches?id=${encodeURIComponent(app)}`);
    if (info.status !== 200) return info;
    return info.data.workbenches.some(item => item.id === app && !item.error) ? ok(id) : mismatch();
  }

  async function restoreApp(row) {
    const {project_id:project,runtime_agent:id,resource_id:resource,backup} = row;
    const app = resource.split('/')[1];
    if (row.marker) {
      const listing = await listAgents(project);
      if (listing.status !== 200 || !listing.data.agents.some(item => item.agentId === id && item.description === row.marker)) return mismatch();
    }
    const restored = await installApp(project,id,app,backup,true);
    if (restored.status !== 200) return restored;
    const checked = await checkApp(project,id,app,digest(backup));
    if (checked.status === 200) forget([project,'app',resource]);
    return checked;
  }

  async function deploy(req, org, key) {
    const [project,kind,resource] = key;
    const [agent,app] = resource.split('/');
    const archive = await rpc(req, app ? appArchive(org.native_host,agent,app) : `${agentApi(org.native_host,agent)}/archive${agentOptions}`);
    if (archive.status !== 200) return archive;
    const revision = digest(archive.data);
    const saved = db.prepare(`SELECT * FROM company_deployments WHERE ${byResource}`).get(...key);
    if (!app) {
      if (saved?.revision === revision) {
        const copy = await exportAgent(project,saved.runtime_agent,saved.marker);
        if (copy.status === 200 && digest(copy.data) === revision) {
          forget(key);
          return ok(saved.runtime_agent);
        }
        if (copy.status !== 200 && copy.status !== 404 && copy.data?.error?.code !== 'publication_mismatch') return copy;
      }
      return publishAgent(key,project,archive.data,runtimeId('agent'));
    }
    let row = pending(key);
    const listing = await listAgents(project);
    if (listing.status !== 200) return listing;
    if (saved) {
      const id = saved.runtime_agent;
      const host = listing.data.agents.find(item => item.agentId === id);
      if (!host || (saved.marker && host.description !== saved.marker)) return mismatch();
      const old = await systemRpc(appArchive(project,id,app));
      if (old.status !== 200) return old;
      const oldRevision = digest(old.data);
      if (saved.revision && oldRevision !== saved.revision) return mismatch();
      if (oldRevision === revision) {
        reserve(key,id,revision,saved.marker);
        return checkApp(project,id,app,revision);
      }
      row = reserve(key,id,revision,saved.marker,old.data);
    } else {
      if (!row || row.revision !== revision) row = reserve(key,runtimeId('app'),revision,randomBytes(24).toString('hex'));
      const host = listing.data.agents.find(item => item.agentId === row.runtime_agent);
      if (host && host.description !== row.marker) { forget(key); return mismatch(); }
      if (!host) {
        const created = await systemRpc(`${projectApi(project)}/agents`, 'POST',
          {agentId:row.runtime_agent,name:'Company Apps',description:row.marker,defaultPlugins:false});
        if (created.status !== 201) return created;
        if (created.data.agent?.agentId !== row.runtime_agent) return mismatch();
      } else {
        const checked = await checkApp(project,row.runtime_agent,app,revision);
        if (checked.status !== 404) {
          if (checked.data?.error?.code === 'publication_mismatch') forget(key);
          return checked;
        }
      }
    }
    const result = await installApp(project,row.runtime_agent,app,archive.data,Boolean(saved));
    return result.status === 200 ? checkApp(project,row.runtime_agent,app,revision) : result;
  }

  async function change(req, org, projects, project, kind, resource) {
    if (!projects.data.projects.some(item => item.projectId === project && item.orgId === org.org_id)) return missing();
    if (!['agent','app'].includes(kind) || resource.split('/').length !== (kind === 'app' ? 2 : 1) || !resource.split('/').every(part => idPattern.test(part))) return missing();
    const key = [project,kind,resource];
    const lock = key.join(':');
    const source = `${org.org_id}:${resource.split('/')[0]}`;
    if (changing.has(lock) || deleting.has(source)) return busy();
    changing.set(lock,source);
    try {
      if (req.method === 'DELETE') {
        db.prepare(`DELETE FROM company_grants WHERE ${byResource}`).run(...key);
        return ok({granted:false});
      }
      const interrupted = pending(key);
      if (interrupted?.backup) {
        const restored = await restoreApp(interrupted);
        if (restored.status !== 200) return restored;
      }
      const items = await catalog(req,org,projects);
      if (items.status !== 200) return items;
      const exists = kind === 'agent' ? items.data.agents.some(item => item.agentId === resource) : items.data.apps.some(item => assetKey(item) === resource);
      if (!exists) return missing();
      try {
        const result = await deploy(req,org,key);
        if (result.status !== 200) return result;
        const row = pending(key);
        transaction(() => {
          if (row) db.prepare('INSERT OR REPLACE INTO company_deployments(project_id,kind,resource_id,runtime_agent,revision,marker) VALUES (?,?,?,?,?,?)')
            .run(...key,result.data,row.revision,row.marker);
          db.prepare('INSERT OR REPLACE INTO company_grants VALUES (?,?,?,?)').run(...key,result.data);
          forget(key);
        });
        return ok({granted:true,runtimeAgent:result.data});
      } finally {
        const row = pending(key);
        if (row?.backup) {
          const restored = await restoreApp(row);
          if (restored.status !== 200) throw new Error(`工作台 ${resource} 等待恢复（${restored.status}）。`);
        }
      }
    } finally { changing.delete(lock); }
  }

  async function route(req, url, path) {
    const method = req.method;
    const companyPath = path.match(/^\/api\/organizations\/([^/]+)\/resources(?:\/([^/]+)\/(agent|app)\/(.+))?$/);
    if (companyPath) {
      const [, id, project, kind, resource] = companyPath;
      const org = getOrg(id);
      const projects = await authority(req, org);
      if (projects.status !== 200) return projects;
      if (!project && method === 'GET') return catalog(req,org,projects);
      if (project && ['PUT','DELETE'].includes(method)) return change(req,org,projects,project,kind,resource);
      return missing();
    }
    const remote = path.startsWith('/server/');
    const local = path.replace(/^\/server\/[^/]+(?=\/api\/)/, '');
    const session = local.match(/^\/api\/sessions\/([^/]+)\/(tasks|steer|retry|retry-now|fork|compact|switch-model|goal|subagents\/[^/]+\/message)$/);
    if (session && !isRead(method)) {
      const found = await rpc(req, `/api/sessions/${encodeURIComponent(session[1])}`);
      if (found.status !== 200) return found;
      const value = found.data.session;
      if (getProject(value.projectId)?.ready && (remote || !validAgent(value.projectId,value.agentId))) return forbidden();
      return undefined;
    }
    const amsp = local.match(/^\/api\/amsp\/v1\/agents\/([^/]+)\/([^/]+)\//);
    if (amsp && getProject(amsp[1])?.ready) return forbidden();
    const scope = local.match(/^\/api\/projects\/([^/]+)\/(agents|app-center)(?:\/(.*))?$/);
    if (!scope) return undefined;
    const [, project, surface, suffix = ''] = scope;
    if (!getProject(project)?.ready) {
      const org = db.prepare('SELECT org_id FROM organizations WHERE native_host=? AND ready=1').get(project);
      const removed = suffix.match(/^([\w-]+)(?:\/workbenches\/([\w-]+))?$/);
      if (!remote && org && surface === 'agents' && method === 'DELETE' && removed) {
        const [, agent, app] = removed;
        const source = `${org.org_id}:${agent}`;
        if (deleting.has(source) || [...changing.values()].includes(source)) return busy();
        deleting.add(source);
        try {
          const result = await rpc(req,path+url.search,method);
          if (result.status >= 200 && result.status < 300) transaction(() => {
            const members = 'project_id IN (SELECT project_id FROM org_projects WHERE org_id=?)';
            for (const table of ['company_grants','company_deployments','company_publications']) {
              if (app) db.prepare(`DELETE FROM ${table} WHERE ${members} AND kind='app' AND resource_id=?`).run(org.org_id,`${agent}/${app}`);
              else db.prepare(`DELETE FROM ${table} WHERE ${members} AND ((kind='agent' AND resource_id=?) OR (kind='app' AND substr(resource_id,1,?)=?))`)
                .run(org.org_id,agent,agent.length+1,`${agent}/`);
            }
          });
          return result;
        } finally { deleting.delete(source); }
      }
      return undefined;
    }
    if (remote) return forbidden();
    if (surface === 'app-center') {
      if (!isRead(method) || suffix === 'hidden') return forbidden();
      if (suffix) return undefined;
      const answer = await rpc(req,path+url.search);
      if (answer.status !== 200) return answer;
      return ok({...answer.data,layout:null,shortcuts:answer.data.shortcuts.filter(item => validApp(project,item.agentId,item.workbenchId))});
    }
    if (!suffix) {
      if (!isRead(method)) return forbidden();
      const answer = await rpc(req,path+url.search);
      if (answer.status !== 200) return answer;
      return ok({...answer.data, agents:answer.data.agents.filter(item => validAgent(project,item.agentId))});
    }
    const [agent, area, app, ...tail] = suffix.split('/');
    if (area === 'plugins' && app === 'project-app-authorizations') {
      return canUseAgent(project, agent) ? undefined : forbidden();
    }
    if (area === 'workbenches') {
      if (!app && isRead(method)) {
        const result = await rpc(req,path+url.search);
        if (result.status !== 200) return result;
        return ok({...result.data, workbenches:result.data.workbenches.filter(item => validApp(project,agent,item.id))});
      }
      if (!validApp(project,agent,app)) return forbidden();
      if (tail[0] === 'api' || (isRead(method) && ['ui','sdk','tabs','manifest.webmanifest','app-center'].includes(tail[0]))) return undefined;
      return forbidden();
    }
    if (area === 'sessions' && !isRead(method) && !validAgent(project,agent)) return forbidden();
    if (area === 'sessions' || (area === 'avatar' && isRead(method) && validAgent(project,agent))) return undefined;
    return forbidden();
  }

  return {migrate,route,canUseAgent};
}
