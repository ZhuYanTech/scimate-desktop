import { systemAppPolicy, systemPath, managementApp, systemPolicyPath } from "./system-apps.mjs";
import { createHash } from 'node:crypto';
import { accessSync, constants, existsSync, globSync, lstatSync, mkdirSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { assetHttpPath, companyAssets } from './company-assets.mjs';
import { isBundledAppPath, projectApps } from './bundled-apps.mjs';
import { installFreeModels } from './free-models.mjs';
import { projectAppTools } from './project-app-tools.mjs';

const semanticId = /^[a-z][a-z0-9_]{1,63}$/;
const projectIdPattern = /^[a-z][a-z0-9_-]{1,63}$/;
const allowedMethods = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE']);
const segment = encodeURIComponent;
const projectPath = id => `/api/projects/${segment(id)}`;
const nativeOrgPath = (host, id) => `${projectPath(host)}/organizations/${segment(id)}`;
const workspacePickerPath = '/api/projects/~organization-workspace';
const workspacePickerRequest = path => path === `${workspacePickerPath}/dirs` || path === `${workspacePickerPath}/workspace-files/create`;
const fail = (status, code, message) => ({ status, data: { error: { code, message } } });
const success = (data, status = 200) => ({ status, data });

export function hierarchyHttpPath(path) {
  const pathname = decodeURIComponent(new URL(path, 'http://localhost').pathname).replace(/^\/server\/[^/]+(?=\/api\/)/, '').replace(/\/$/, '');
  return !!managementApp(pathname,"PUT") || systemPath(pathname) || isBundledAppPath(pathname) || assetHttpPath(pathname) || workspacePickerRequest(pathname) || pathname === '/api/projects' || /^\/api\/organizations(?:\/|$)/.test(pathname) ||
    /^\/api\/projects\/[^/]+(?:$|\/chat-defaults$|\/organizations(?:\/|$)|\/agents\/[^/]+\/sessions$)/.test(pathname);
}

function isWithin(path, base) {
  const subpath = relative(base, path);
  return subpath === '' || (subpath !== '..' && !subpath.startsWith(`..${sep}`) && !isAbsolute(subpath));
}

async function jsonBody(req) {
  const parts = [];
  let bytes = 0;
  for await (const part of req) {
    bytes += part.length;
    if (bytes > 64 * 1024) throw new Error('请求数据过大。');
    parts.push(part);
  }
  const value = JSON.parse(Buffer.concat(parts).toString() || '{}');
  if (!value || Array.isArray(value) || typeof value !== 'object') throw new Error('需要 JSON 对象。');
  return value;
}

export function organizationHierarchy({ root, rpc, systemRpc, model, port }) {
  let db;
  let assets;
  let bundled;
  let appTools;
  let systemApps;
  const pending = new Set();
  const getOrg = id => db.prepare('SELECT * FROM organizations WHERE org_id=?').get(id);
  const getProject = id => db.prepare(`SELECT p.*, o.workspace AS org_workspace FROM org_projects p
    JOIN organizations o ON o.org_id=p.org_id WHERE p.project_id=?`).get(id);
  const nativeProjectExists = id => existsSync(join(root, 'projects', id, '.project_config.toml'));
  const orgRecordExists = (host, id) => existsSync(join(root, 'projects', host, 'organizations', id, 'org_config.toml'));

  // Internal provisioning and restart recovery use the owner recorded by this gateway.
  // Browser requests continue to use their native session and the project membership checks.
  function projectMaintenance(path, method, data) {
    const projectId = /^\/api\/projects\/([\w-]+)(?:\/|$)/.exec(path)?.[1];
    const owner = projectId && (getProject(projectId)?.owner_id ??
      db.prepare('SELECT owner_id FROM organizations WHERE native_host=?').get(projectId)?.owner_id);
    return systemRpc(path, method, data, owner || undefined);
  }

  function workspaceFor(org, id) {
    return join(org.workspace, 'projects', id);
  }

  function makeWorkspace(path, parent) {
    mkdirSync(parent, { recursive: true, mode: 0o700 });
    if (realpathSync(parent) !== parent) throw new Error('工作区父目录不能指向其他位置。');
    mkdirSync(path, { recursive: true, mode: 0o700 });
    if (realpathSync(path) !== path || !isWithin(path, parent)) throw new Error('工作区目录与归属关系不一致。');
  }

  async function applyProjectDefaults(org, id) {
    const workspace = workspaceFor(org, id);
    makeWorkspace(workspace, join(org.workspace, 'projects'));
    const path = `${projectPath(id)}/chat-defaults`;
    const saved = await projectMaintenance(path);
    if (saved.status !== 200) throw new Error(`无法读取项目 ${id} 的对话默认值。`);
    if (saved.data.workspace !== workspace) {
      const update = await projectMaintenance(path, 'PUT', { ...saved.data, workspace });
      if (update.status !== 200) throw new Error(`无法保存项目 ${id} 的工作区。`);
    }
  }

  async function start() {
    db = new DatabaseSync(systemPolicyPath(root));
    db.exec(`PRAGMA foreign_keys=ON;
      CREATE TABLE IF NOT EXISTS organizations (
        org_id TEXT PRIMARY KEY, native_host TEXT NOT NULL UNIQUE, owner_id TEXT NOT NULL,
        workspace TEXT NOT NULL UNIQUE, ready INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS org_projects (
        project_id TEXT PRIMARY KEY, org_id TEXT NOT NULL REFERENCES organizations(org_id),
        owner_id TEXT NOT NULL, workspace TEXT NOT NULL UNIQUE, ready INTEGER NOT NULL DEFAULT 0
      );`);
    for (const file of globSync('projects/*/organizations/*/org_config.toml', {cwd: root})) {
      const [, host, , id] = file.split(sep);
      if (getOrg(id)?.native_host === host) continue;
      if (getOrg(id)) throw new Error(`旧组织 ID 重复：${id}。`);
      const detail = await systemRpc(nativeOrgPath(host, id));
      if (detail.status !== 200) throw new Error(`无法读取待迁移组织 ${id}。`);
      const workspace = realpathSync(detail.data.settings?.workspace || join(root, 'projects', host, 'organizations', id, 'workspace'));
      const owner = detail.data.createdBy;
      db.prepare('INSERT INTO organizations VALUES (?,?,?,?,1)').run(id, host, owner, workspace);
    }
    // 旧团队工作台中已确认属于这家组织的两个项目；其他历史项目待明确归属。
    const legacyOrg = getOrg('co_team_ui_qa');
    if (legacyOrg?.native_host === 'team_org_qa_1202') {
      for (const id of ['team_product', 'team_research']) {
        if (!nativeProjectExists(id)) continue;
        db.prepare('INSERT OR IGNORE INTO org_projects VALUES (?,?,?,?,0)')
          .run(id, legacyOrg.org_id, legacyOrg.owner_id, workspaceFor(legacyOrg, id));
      }
    }
    for (const project of db.prepare('SELECT * FROM org_projects WHERE ready=0').all()) {
      if (!nativeProjectExists(project.project_id)) continue;
      await applyProjectDefaults(getOrg(project.org_id), project.project_id);
      db.prepare('UPDATE org_projects SET ready=1 WHERE project_id=?').run(project.project_id);
    }
    for (const org of db.prepare('SELECT * FROM organizations WHERE ready=0').all()) {
      if (orgRecordExists(org.native_host, org.org_id)) db.prepare('UPDATE organizations SET ready=1 WHERE org_id=?').run(org.org_id);
    }
    systemApps = systemAppPolicy(db, rpc, process.env.SCIMATE_SYSTEM_APP_CATALOG);
    bundled = projectApps({db, root, projectsFor, rpc});
    await bundled.registerDirectory(process.env.SCIMATE_APP_CATALOG);
    assets = companyAssets({db,rpc,systemRpc:projectMaintenance,getOrg,getProject,projectsFor});
    appTools = projectAppTools({root, ...bundled.toolAccess, systemRpc, projectsFor: authorizedProjects, canUseAgent: assets.canUseAgent});
    await assets.migrate();
  }

  function projectsFor(req) {
    return authorizedProjects((path) => rpc(req, path));
  }

  async function authorizedProjects(call) {
    const result = await call('/api/projects');
    if (result.status !== 200) return result;
    const hosts = new Set(db.prepare('SELECT native_host FROM organizations').all().map(row => row.native_host));
    return success({ projects: result.data.projects.flatMap(project => {
      const entry = getProject(project.projectId);
      if (entry && !entry.ready) return [];
      return [{ ...project, ...(hosts.has(project.projectId) ? { organizationHost: true } : {}),
        ...(entry ? { orgId: entry.org_id, workspace: entry.workspace } : {}) }];
    }) });
  }

  async function organizationUser(req) {
    const who = await rpc(req, '/api/me');
    if (who.status !== 200) return who;
    return who.data.companyMode ? who : fail(403, 'company_mode_disabled', '组织功能尚未启用。');
  }

  const pickerRoot = join(root, 'organization-workspace-choices');
  const pickerHome = userId => join(pickerRoot, createHash('sha256').update(userId).digest('hex'));
  const invalidWorkspace = () => fail(400, 'invalid_workspace', '请选择可读写且可作为组织工作区的本机目录。');

  function existingDirectory(path) {
    if (typeof path !== 'string' || !isAbsolute(path)) throw new Error('工作区必须是绝对路径。');
    const real = realpathSync(path);
    if (!statSync(real).isDirectory()) throw new Error('工作区必须是目录。');
    return real;
  }

  async function browseOrganizationWorkspace(req, url, path, method) {
    const list = path.endsWith('/dirs') && method === 'GET';
    const create = path.endsWith('/create') && method === 'POST';
    if (!list && !create) return fail(405, 'method_not_allowed', '工作区选择不支持此操作。');
    const who = await organizationUser(req);
    if (who.status !== 200) return who;
    const projects = await projectsFor(req);
    if (projects.status !== 200) return projects;
    const anchor = projects.data.projects[0]?.projectId;
    const nativeSuffix = list ? '/dirs' : '/workspace-files/create';
    if (anchor) return create
      ? rpc(req, `${projectPath(anchor)}${nativeSuffix}${url.search}`, method, await jsonBody(req))
      : rpc(req, `${projectPath(anchor)}${nativeSuffix}${url.search}`, method);

    // 没有项目访问权限时，仅浏览自己的目录，沿用原生目录列表的返回格式。
    const home = pickerHome(who.data.user.userId);
    makeWorkspace(home, pickerRoot);
    const requested = url.searchParams.get(list ? 'path' : 'workspace');
    let dir;
    try {
      dir = existingDirectory(requested || home);
      if (!isWithin(dir, home)) return fail(403, 'workspace_scope', '请选择个人工作区目录下的文件夹。');
    } catch {
      return fail(404, 'dir_not_found', '目录不存在或无法访问。');
    }
    if (list) {
      try {
        const entries = readdirSync(dir, { withFileTypes: true })
          .filter(entry => entry.isDirectory() || entry.isFile())
          .map(entry => ({ name: entry.name, path: join(dir, entry.name), kind: entry.isDirectory() ? 'dir' : 'file' }))
          .sort((a, b) => a.name.localeCompare(b.name));
        return success({ path: dir, parent: dir === home ? null : dirname(dir), platform: process.platform, entries });
      } catch {
        return fail(403, 'dir_permission_denied', '无法读取所选目录。');
      }
    }
    const body = await jsonBody(req);
    if (body.kind !== 'dir' || typeof body.path !== 'string' || !body.path.trim() || /[/\\\0]/.test(body.path) || body.path === '.' || body.path === '..') {
      return fail(400, 'bad_request', '请输入有效的文件夹名称。');
    }
    try {
      if (realpathSync(dir) !== dir) return invalidWorkspace();
      mkdirSync(join(dir, body.path), { mode: 0o700 });
      return success(undefined, 204);
    } catch (error) {
      return error.code === 'EEXIST'
        ? fail(409, 'already_exists', '此文件夹已存在。')
        : fail(400, 'invalid_workspace', '无法在所选位置创建文件夹。');
    }
  }

  async function createOrganization(req, body) {
    const who = await organizationUser(req);
    if (who.status !== 200) return who;
    const { userId, isAdmin } = who.data.user;
    const { orgId: id, mission } = body;
    if (typeof id !== 'string' || !semanticId.test(id) || typeof mission !== 'string' || !mission.trim() || mission.length > 4000 || body.projectId !== undefined) {
      return fail(400, 'bad_request', '请填写有效的组织 ID 和使命。');
    }
    const automaticRoot = join(root, 'organization-workspaces');
    let workspace = join(automaticRoot, id);
    if (body.workspace !== undefined) {
      const listing = await projectsFor(req);
      if (listing.status !== 200) return listing;
      const canBrowseLocal = listing.data.projects.length > 0;
      try {
        workspace = existingDirectory(body.workspace);
        const personalRoot = pickerHome(userId);
        const inPersonalArea = workspace !== personalRoot && isWithin(workspace, personalRoot);
        if ((!canBrowseLocal && !inPersonalArea) ||
            (!inPersonalArea && (isWithin(workspace, root) || isWithin(root, workspace)))) return invalidWorkspace();
        accessSync(workspace, constants.R_OK | constants.W_OK | constants.X_OK);
        const projectsDir = join(workspace, 'projects');
        const entry = lstatSync(projectsDir, { throwIfNoEntry: false });
        if (entry) {
          if (!entry.isDirectory() || existingDirectory(projectsDir) !== projectsDir) return invalidWorkspace();
          accessSync(projectsDir, constants.R_OK | constants.W_OK | constants.X_OK);
        }
      } catch {
        return invalidWorkspace();
      }
    }
    const key = `org:${id}`;
    const previous = getOrg(id);
    const suffix = `orghost_${createHash('sha256').update(id).digest('hex').slice(0, 16)}`;
    const host = previous?.native_host ?? (isAdmin ? suffix : `${userId}-${suffix}`);
    if (pending.has(key) || previous?.ready || (previous && previous.owner_id !== userId) ||
        orgRecordExists(host, id) || (!previous && nativeProjectExists(host))) {
      return fail(409, 'org_exists', '组织 ID 已被占用。');
    }
    const conflict = db.prepare('SELECT workspace FROM organizations WHERE org_id<>?').all(id)
      .some(entry => isWithin(workspace, entry.workspace) || isWithin(entry.workspace, workspace));
    if (conflict) return fail(409, 'workspace_in_use', '此目录与其他组织的工作区重叠，请选择其他目录。');

    pending.add(key);
    try {
      if (body.workspace === undefined) makeWorkspace(workspace, automaticRoot);
      if (previous) {
        db.prepare('UPDATE organizations SET workspace=? WHERE org_id=? AND ready=0').run(workspace, id);
      } else {
        db.prepare('INSERT INTO organizations VALUES (?,?,?,?,0)').run(id, host, userId, workspace);
      }
      if (!nativeProjectExists(host)) {
        const created = await rpc(req, '/api/projects', 'POST', {projectId:host, name:body.name || id});
        if (created.status >= 300) return created;
      }
      if (model) {
        const configured = await installFreeModels((...args)=>rpc(req,...args),host,port);
        if (configured.status >= 300) return configured;
      }
      const result = await rpc(req, `${projectPath(host)}/organizations`, 'POST', { ...body, workspace });
      if (result.status < 300) db.prepare('UPDATE organizations SET ready=1 WHERE org_id=?').run(id);
      return result;
    } finally {
      pending.delete(key);
    }
  }

  async function createProject(req, body, orgId) {
    const org = getOrg(orgId);
    if (!org?.ready) return fail(404, 'not_found', '组织不存在或无权访问。');
    const listing = await projectsFor(req);
    if (listing.status !== 200) return listing;
    const authority = listing.data.projects.find(project => project.projectId === org.native_host);
    if (!authority) return fail(404, 'not_found', '组织不存在或无权访问。');
    if (authority.role !== 'owner') return fail(403, 'forbidden', '只有组织管理员可以创建项目。');
    const { projectId, name } = body;
    if (typeof projectId !== 'string' || !projectIdPattern.test(projectId)) return fail(400, 'bad_request', '项目 ID 格式不正确。');
    const key = `project:${projectId}`;
    if (pending.has(key)) return fail(409, 'project_exists', '项目正在创建。');
    pending.add(key);
    try {
      const previous = getProject(projectId);
      if (previous?.ready || (previous && previous.org_id !== orgId) || (!previous && nativeProjectExists(projectId))) return fail(409, 'project_exists', '项目 ID 已被占用。');
      if (!previous) db.prepare('INSERT INTO org_projects VALUES (?,?,?,?,0)').run(projectId, orgId, authority.ownerUserId, workspaceFor(org, projectId));
      let project;
      if (!nativeProjectExists(projectId)) {
        const result = await rpc(req, '/api/projects', 'POST', { projectId, name });
        if (result.status >= 300) {
          if (result.status < 500) db.prepare('DELETE FROM org_projects WHERE project_id=? AND ready=0').run(projectId);
          return result;
        }
        project = result.data.project;
      } else {
        const result = await rpc(req, '/api/projects');
        project = result.data.projects?.find(item => item.projectId === projectId);
        if (!project) return fail(404, 'not_found', '项目不存在或无权访问。');
      }
      if (model && !previous) {
        const configured = await projectMaintenance(`${projectPath(projectId)}/models`, 'PUT', model);
        if (configured.status >= 300) return configured;
      }
      await applyProjectDefaults(org, projectId);
      db.prepare('UPDATE org_projects SET ready=1 WHERE project_id=?').run(projectId);
      return success({ project: { ...project, orgId, workspace: workspaceFor(org, projectId) } }, 201);
    } finally {
      pending.delete(key);
    }
  }

  async function route(req, url) {
    const path = decodeURIComponent(url.pathname).replace(/\/$/, '');
    if (path.startsWith('/server/') && hierarchyHttpPath(path) && !['GET','HEAD'].includes(req.method)) {
      const id = path.match(/\/api\/projects\/([\w-]+)/)?.[1];
      if (!id || getProject(id) || /\/organizations(?:\/|$)/.test(path)) return fail(400, 'workspace_scope', '组织工作区和归属由本机服务管理。');
    }
    const method = req.method;
    if (!allowedMethods.has(method)) return undefined;
    if (method !== 'GET' && method !== 'HEAD' && req.headers.origin && req.headers.origin !== url.origin) {
      return fail(403, 'forbidden', '请求来源不匹配。');
    }
    const systemResult = await systemApps(req, path);
    if (systemResult) return systemResult;
    if (isBundledAppPath(path)) return bundled(req, url, path);
    if (isBundledAppPath(path.replace(/^\/server\/[^/]+(?=\/api\/)/, ''))) return fail(404, 'app_not_found', 'Application unavailable on this server.');
    if (workspacePickerRequest(path)) return browseOrganizationWorkspace(req, url, path, method);
    if (assetHttpPath(path)) {
      const result = await assets.route(req,url,path);
      if (result) return result;
    }
    if (path === '/api/projects' && method === 'GET') return projectsFor(req);
    if (path === '/api/projects' && method === 'POST') {
      const body = await jsonBody(req);
      if (body.orgId !== undefined) {
        return typeof body.orgId === 'string' && semanticId.test(body.orgId)
          ? createProject(req, body, body.orgId) : fail(400, 'bad_request', '无效的组织 ID。');
      }
      return rpc(req, '/api/projects', 'POST', { projectId: body.projectId, name: body.name });
    }
    if (path === '/api/organizations' && method === 'POST') return createOrganization(req, await jsonBody(req));
    if (path === '/api/organizations' && method === 'GET') {
      const listing = await projectsFor(req);
      if (listing.status !== 200) return listing;
      const hosts = new Set(listing.data.projects.map(item => item.projectId));
      const rows = db.prepare('SELECT * FROM organizations WHERE ready=1').all().filter(org => hosts.has(org.native_host));
      const replies = await Promise.all(rows.map(org => rpc(req, `${projectPath(org.native_host)}/organizations`)));
      if (replies.some(reply => reply.status >= 300)) return fail(502, 'organization_list_failed', '无法读取部分组织，请重试。');
      return success({ organizations: replies.flatMap((reply, index) => reply.data.organizations.filter(org => org.orgId === rows[index].org_id)) });
    }
    const orgRoute = path.match(/^\/api\/organizations\/([a-z][a-z0-9_]{1,63})(?:\/(.*))?$/);
    if (orgRoute) {
      const [, id, suffix] = orgRoute;
      if (suffix === 'projects' && method === 'POST') return createProject(req, await jsonBody(req), id);
      const org = getOrg(id);
      if (!org?.ready) return fail(404, 'not_found', '组织不存在或无权访问。');
      if (suffix === 'projects' && method === 'GET') {
        const listing = await projectsFor(req);
        if (listing.status !== 200) return listing;
        const projects = listing.data.projects.filter(project => project.orgId === id);
        if (!projects.length && !listing.data.projects.some(project => project.projectId === org.native_host)) {
          return fail(404, 'not_found', '组织不存在或无权访问。');
        }
        return success({ projects });
      }
      if (suffix) return fail(404, 'not_found', '组织接口不存在。');
      return handleNativeOrganization(req, url, org, undefined);
    }
    const legacy = path.match(/^\/api\/projects\/([\w-]+)\/organizations(?:\/([\w-]+)(?:\/(.*))?)?$/);
    if (legacy) {
      if (!legacy[2] && method === 'POST') return fail(400, 'organization_root_required', '请使用组织创建接口。');
      if (legacy[2]) {
        const org = getOrg(legacy[2]);
        if (!org?.ready || org.native_host !== legacy[1]) return fail(404, 'not_found', '组织不存在或无权访问。');
        if (!legacy[3] && (method === 'GET' || method === 'DELETE' || method === 'PATCH')) return handleNativeOrganization(req, url, org, undefined);
      }
    }
    const managed = path.match(/^\/api\/projects\/([\w-]+)\/(chat-defaults|agents\/[\w-]+\/sessions)$/);
    if (managed && ((managed[2] === 'chat-defaults' && method === 'PUT') || method === 'POST')) {
      const project = getProject(managed[1]);
      if (!project?.ready) return undefined;
      if (url.searchParams.has('server') || req.headers['x-penguin-server']) return fail(400, 'workspace_scope', '此项目使用本机组织工作区。');
      const body = await jsonBody(req);
      const workspace = body.workspace || project.workspace;
      try {
        if (typeof workspace !== 'string' || !isAbsolute(workspace) || !isWithin(realpathSync(project.workspace), realpathSync(project.org_workspace)) ||
            !isWithin(realpathSync(workspace), realpathSync(project.workspace)) || !statSync(workspace).isDirectory()) throw new Error();
      } catch {
        return fail(400, 'workspace_scope', '请使用项目工作区或其下已有的目录。');
      }
      return rpc(req, path + url.search, method, { ...body, workspace:realpathSync(workspace) });
    }
    if (method === 'DELETE' && /^\/api\/projects\/[\w-]+$/.test(path)) {
      const id = path.split('/').at(-1);
      if (db.prepare('SELECT 1 FROM organizations WHERE native_host=?').get(id)) return fail(409, 'organization_host', '请通过组织管理入口操作。');
      if (getProject(id)) {
        const result = await rpc(req, path + url.search, method);
        if (result.status < 300) db.prepare('DELETE FROM org_projects WHERE project_id=?').run(id);
        return result;
      }
    }
    return undefined;
  }

  async function handleNativeOrganization(req, url, org, suffix) {
    const method = req.method;
    const path = nativeOrgPath(org.native_host, org.org_id) + (suffix ? `/${suffix}` : '') + url.search;
    if (!suffix && method === 'DELETE') {
      const listing = await projectsFor(req);
      if (listing.status !== 200) return listing;
      const authority = listing.data.projects.find(project => project.projectId === org.native_host);
      if (!authority) return fail(404, 'not_found', '组织不存在或无权访问。');
      if (authority.role !== 'owner') return fail(403, 'forbidden', '只有组织管理员可以删除组织。');
      if (db.prepare('SELECT 1 FROM org_projects WHERE org_id=?').get(org.org_id)) {
        return fail(409, 'organization_has_projects', '请先处理组织下的项目。');
      }
    }
    const body = ['POST', 'PUT', 'PATCH'].includes(method) ? await jsonBody(req) : undefined;
    if (!suffix && method === 'PATCH' && body?.workspace !== undefined && body.workspace !== org.workspace) {
      return fail(400, 'workspace_scope', '组织工作区是其项目的根目录，不能直接替换。');
    }
    const result = await rpc(req, path, method, body);
    if (!suffix && method === 'DELETE' && result.status < 300) {
      db.prepare('DELETE FROM organizations WHERE org_id=?').run(org.org_id);
    }
    if (!suffix && result.status === 200) {
      if (method === 'GET') return success({ ...result.data, workspace:org.workspace, settings:{ ...result.data.settings, workspace:org.workspace } });
      if (method === 'PATCH') return success({ ...result.data, workspace:org.workspace });
    }
    return result;
  }

  function redirectLegacy(url) {
    const match = url.pathname.match(/^\/org\/([\w-]+)\/([\w]+)(\/.*)?$/);
    if (!match) return undefined;
    const [, host, id, suffix = '/overview'] = match;
    return getOrg(id)?.native_host === host ? `/org/${id}${suffix}${url.search}` : undefined;
  }

  return { start, route, redirectLegacy, redirectSystemApp: (url) => systemApps.redirect(url),
    appTools: (request) => appTools(request), close: () => db?.close() };
}
