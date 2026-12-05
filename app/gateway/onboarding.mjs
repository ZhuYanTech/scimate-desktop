import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';

const fields = {
  profile: { displayName: 32, role: 100, goals: 1000 },
  mode: { mode: 20 },
  organization: { orgName: 100, orgId: 64, mission: 1000, workspace: 4096 },
};
const orgIdPattern = /^[a-z][a-z0-9_]{1,63}$/;
const ok = data => ({ status: 200, data });
const fail = (status, code, message) => ({ status, data: { error: { code, message } } });
const invalid = () => fail(400, 'setup_incomplete', 'Check the fields in this step.');
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

async function readBody(req) {
  const parts = [];
  let bytes = 0;
  for await (const part of req) {
    bytes += part.length;
    if (bytes > 32 * 1024) throw new SyntaxError('JSON body is too large');
    parts.push(part);
  }
  return JSON.parse(Buffer.concat(parts).toString() || '{}');
}

function firstIncomplete(profile) {
  if (!profile.displayName?.trim() || [...profile.displayName].length > fields.profile.displayName) return 'profile';
  if (profile.mode !== 'personal' && profile.mode !== 'organization') return 'mode';
  if (profile.mode === 'organization' && (!profile.orgName?.trim() || !orgIdPattern.test(profile.orgId ?? '') || !profile.mission?.trim())) return 'organization';
  return 'review';
}

function stepsFor(profile) {
  return profile.mode === 'organization' ? ['profile', 'mode', 'organization', 'review'] : ['profile', 'mode', 'review'];
}

export function onboardingService({ root, rpc, hierarchy }) {
  const directory = join(root, 'onboarding');
  const locks = new Set();
  const migrations = new Map();
  const fileFor = id => join(directory, `${createHash('sha256').update(id).digest('hex')}.json`);

  function read(id) {
    const file = fileFor(id);
    if (!existsSync(file)) return { step: 'profile', profile: {}, complete: false };
    // 保留旧版已收集的资料和完成状态，丢弃对话和模型状态。
    const { version, step, profile = {}, complete, destination, organization } = JSON.parse(readFileSync(file, 'utf8'));
    const next = firstIncomplete(profile);
    const steps = stepsFor(profile);
    const savedStep = version >= 2 && steps.includes(step) && steps.indexOf(step) <= steps.indexOf(next) ? step : next;
    return { version, step: complete ? 'complete' : savedStep, profile, complete: !!complete, destination, organization };
  }

  function save(id, state) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    const file = fileFor(id);
    writeFileSync(`${file}.tmp`, JSON.stringify({ ...state, version: 3 }), { mode: 0o600 });
    renameSync(`${file}.tmp`, file);
  }

  function view({ step, profile, complete, destination, organization }) {
    return { step, profile, complete, destination, canEdit: !organization };
  }

  async function finish(req, state, id) {
    if (state.step !== 'review' || firstIncomplete(state.profile) !== 'review') return invalid();
    const { displayName, mode, orgId, orgName, mission, workspace } = state.profile;
    if (mode === 'organization' && !state.organization) {
      const payload = { orgId, name: orgName, mission, ...(workspace ? { workspace } : {}) };
      const internal = Readable.from([Buffer.from(JSON.stringify(payload))]);
      internal.method = 'POST';
      internal.headers = req.headers;
      const created = await hierarchy.route(internal, new URL('/api/organizations', `http://${req.headers.host}`));
      if (!created || created.status >= 300) return created ?? fail(500, 'setup_failed', 'Organization could not be created.');
      state.organization = { orgId };
      save(id, state);
    }
    const profile = await rpc(req, '/api/me/profile', 'PUT', { displayName });
    if (profile.status >= 300) return profile;
    const savedProfile = mode === 'organization' ? state.profile : { displayName, role: state.profile.role, goals: state.profile.goals, mode };
    const prefs = await rpc(req, '/api/me/prefs', 'PUT', {
      onboarding: { version: 3, complete: true, profile: savedProfile },
      workMode: mode === 'organization' ? 'company' : 'dev',
    });
    if (prefs.status >= 300) return prefs;
    const done = { ...state, profile: savedProfile, step: 'complete', complete: true, destination: mode === 'organization' ? '/org' : '/chat' };
    save(id, done);
    return ok(view(done));
  }

  async function migrateModePreference(req, state, id) {
    if (!state.complete || state.version >= 3) return null;
    const result = await rpc(req, '/api/me/prefs');
    if (result.status >= 300) return result;
    const prefs = result.data.prefs;
    // 旧向导把个人模式写成了关闭组织功能。仅迁移这批由向导写入的设置。
    if (prefs.onboarding?.complete && prefs.onboarding.version < 3) {
      const patch = { onboarding: { ...prefs.onboarding, version: 3 } };
      if (!prefs.workspaceAvailability && state.profile.mode === 'personal' && prefs.companyMode === false) patch.companyMode = true;
      if (prefs.workMode === undefined) patch.workMode = state.profile.mode === 'organization' ? 'company' : 'dev';
      const updated = await rpc(req, '/api/me/prefs', 'PUT', patch);
      if (updated.status >= 300) return updated;
    }
    save(id, state);
    return null;
  }

  async function route(req, url) {
    if (url.pathname !== '/api/onboarding') return;
    const who = await rpc(req, '/api/me');
    if (who.status !== 200) return who;
    const id = who.data.user.userId;
    if (req.method === 'GET') {
      const state = read(id);
      if (state.complete && !(state.version >= 3)) {
        let pending = migrations.get(id);
        if (!pending) {
          pending = migrateModePreference(req, state, id).finally(() => migrations.delete(id));
          migrations.set(id, pending);
        }
        const migration = await pending;
        if (migration) return migration;
      }
      return ok(view(state));
    }
    if (req.method !== 'POST') return fail(405, 'method_not_allowed', 'Method not allowed.');
    if (req.headers.origin !== url.origin) return fail(403, 'forbidden', 'Same-origin request required.');
    if (locks.has(id)) return fail(409, 'setup_busy', 'Setup is busy. Retry shortly.');
    locks.add(id);
    try {
      const current = read(id);
      if (current.complete) return ok(view(current));
      const input = await readBody(req);
      if (!isObject(input)) return invalid();
      if (input.action === 'finish') return await finish(req, current, id);
      if (current.organization) return fail(409, 'setup_failed', 'Finish saving the organization you created.');
      if (input.step !== current.step) return fail(409, 'setup_step_changed', 'Setup changed. Reload to continue.');
      // Desktop collects profile and mode on one page. Commit both together so a
      // failed write or restored draft cannot strand the form between those steps.
      const workspace = ['workspace', 'workspace-draft'].includes(input.action) && ['profile', 'mode'].includes(current.step);
      if (!workspace && !['next', 'back', 'draft'].includes(input.action)) return invalid();
      const steps = stepsFor(current.profile);
      const index = steps.indexOf(current.step);
      const limits = workspace ? { ...fields.profile, ...fields.mode } : fields[current.step] ?? {};
      const profile = { ...current.profile };
      if (input.fields !== undefined && !isObject(input.fields)) return invalid();
      for (const [key, value] of Object.entries(input.fields ?? {})) {
        if (!Object.hasOwn(limits, key) || typeof value !== 'string' || [...value].length > limits[key]) return invalid();
        if (key === 'mode' && !['', 'personal', 'organization'].includes(value)) return invalid();
        profile[key] = key === 'workspace' ? value : value.trim();
      }
      let step = current.step;
      if (input.action === 'workspace') {
        if (['profile', 'mode'].includes(firstIncomplete(profile))) return invalid();
        step = profile.mode === 'organization' ? 'organization' : 'review';
      }
      if (input.action === 'next') {
        const nextSteps = stepsFor(profile);
        const next = nextSteps[index + 1];
        if (!next || nextSteps.indexOf(firstIncomplete(profile)) <= index) return invalid();
        step = next;
      }
      if (input.action === 'back') step = steps[Math.max(0, index - 1)];
      const updated = { ...current, step, profile };
      save(id, updated);
      return ok(view(updated));
    } finally {
      locks.delete(id);
    }
  }
  return { route };
}
