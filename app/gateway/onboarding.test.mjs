import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';
import { onboardingService } from './onboarding.mjs';

test('desktop profile and mode share one durable step; a service client can resume it', async t => {
  const root = mkdtempSync(join(tmpdir(), 'scimate-onboarding-'));
  t.after(() => rmSync(root, {recursive:true, force:true}));
  const url = new URL('http://localhost/api/onboarding');
  const rpc = async () => ({status:200, data:{user:{userId:'tester'}}});
  const {route} = onboardingService({root, rpc});
  const read = async () => (await route({method:'GET'}, url)).data;
  const post = async (step, action, fields) => {
    const req = Readable.from([Buffer.from(JSON.stringify({step, action, fields}))]);
    return route(Object.assign(req, {method:'POST', headers:{origin:url.origin}}), url);
  };
  const fields = {displayName:'Ada', mode:'organization', role:'Researcher'};
  assert.equal((await post('profile', 'workspace-draft', fields)).data.step, 'profile');
  assert.equal((await post('profile', 'workspace', {...fields, displayName:' '})).status, 400);
  assert.deepEqual((await read()).profile, fields);
  assert.equal((await post('profile', 'workspace', fields)).data.step, 'organization');
  assert.equal((await post('profile', 'workspace', fields)).status, 409);
  assert.equal((await post('organization', 'workspace', fields)).status, 400);
  assert.equal((await post('organization', 'back', {orgName:'Lab'})).data.step, 'mode');
  const next = await post('mode', 'next', {mode:'personal'});
  assert.equal(next.data.step, 'review');
  assert.equal(next.data.profile.orgName, 'Lab');
  const done = await post('review', 'finish', {});
  assert.equal(done.data.destination, '/chat');
  assert.equal(done.data.profile.orgName, undefined);
  assert.equal((await read()).complete, true);
});
