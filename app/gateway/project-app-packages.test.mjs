import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { Readable } from "node:stream";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { packageRegistry } from "./project-app-packages.mjs";
import { projectApps } from "./bundled-apps.mjs";
import { projectAppTools } from "./project-app-tools.mjs";

const { zipSync } = createRequire(
  new URL("../../source/packages/server/package.json", import.meta.url),
)("fflate");
function archive(
  version,
  backend = "function handle() { return {status:200,data:{}}; }",
  id = "sample",
  tools,
) {
  const files = {
    "frontend.js": Buffer.from("void 0"),
    "frontend.css": Buffer.from("body{}"),
    "backend.js": Buffer.from(backend),
  };
  const integrity = Object.fromEntries(
    Object.entries(files).map(([k, v]) => [
      k,
      createHash("sha256").update(v).digest("hex"),
    ]),
  );
  const spec = {
    api: 1,
    title: "Sample",
    titleZh: "示例",
    storage: { file: "sample.sqlite", table: "rows" },
    integrity,
    ...(tools === undefined ? {} : { tools }),
  };
  return Buffer.from(
    zipSync({
      ...files,
      "package.json": Buffer.from(
        JSON.stringify({ name: id, version, scimate: spec }),
      ),
    }),
  );
}

test("atomic package publication preserves an active release on conflicts and validation failures", async (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const rpc = async (req) => ({
    status: 200,
    data: { user: { isAdmin: req.admin } },
  });
  const registry = packageRegistry(db, rpc);
  const v1 = archive("1.0.0"),
    v2 = archive("1.1.0");
  const url = new URL("http://localhost/api/project-app-packages");
  const send = (zip, { admin = true, busy = false } = {}) =>
    registry.manage(
      Object.assign(Readable.from([zip]), {
        method: "POST",
        admin,
        headers: { "content-type": "application/zip" },
      }),
      url,
      undefined,
      () => busy,
    );
  assert.equal((await send(v1, { admin: false })).status, 403);
  assert.deepEqual(registry.list(), []);
  assert.equal((await send(archive("1.0.0", undefined, "models"))).status, 400);
  assert.equal(
    (await registry.manage({ method: "GET", admin: true }, url, "models"))
      .status,
    403,
  );
  assert.equal((await send(v1)).status, 201);
  assert.equal((await send(v1)).data.unchanged, true);
  assert.equal(
    (await send(archive("1.1.0", "function handle(){throw Error()}"))).status,
    400,
  );
  assert.equal((await send(v2)).data.error.code, "confirm_update");
  url.searchParams.set("replace", "1.0.0");
  assert.equal((await send(v2, { busy: true })).status, 409);
  assert.deepEqual(
    Buffer.from(
      (await registry.manage({ method: "GET", admin: true }, url, "sample"))
        .bytes,
    ),
    v1,
  );
  assert.equal((await send(v2)).status, 201);
  assert.equal((await send(v1)).status, 409);
  assert.equal(
    (await packageRegistry(db, rpc).load("sample")).version,
    "1.1.0",
  );
});

test("project tools enforce scoped discovery, draft isolation, permissions and transactional receipts", async (t) => {
  const db = new DatabaseSync(":memory:");
  const root = mkdtempSync(join(realpathSync(tmpdir()), "scimate-tool-"));
  t.after(() => { db.close(); rmSync(root, { recursive: true, force: true }); });
  const createdAt = "2026-12-01T00:00:00Z";
  const project = { projectId: "alpha", name: "Alpha", createdAt, ownerUserId: "owner" };
  let members = ["owner", "member", "reader"];
  let grant = createdAt;
  const rpc = async (req, path) => {
    if (path === "/api/me") return { status: 200, data: { user: { userId: req.user, isAdmin: req.user === "owner" } } };
    const roster = members.map((userId) => ({ userId, role: userId === "owner" ? "owner" : "member",
      createdAt: userId === "member" ? grant : createdAt }));
    if (path === "/api/projects") return { status: 200, data: { projects: members.includes(req.user)
      ? [{ ...project, role: req.user === "owner" ? "owner" : "member" }] : [] } };
    if (path === "/api/projects/alpha/members" && members.includes(req.user)) return { status: 200, data: { members: roster } };
    return { status: 404, data: {} };
  };
  const apps = projectApps({ db, root, rpc, projectsFor: (req) => rpc(req, "/api/projects") });
  const tools = projectAppTools({ root, ...apps.toolAccess, projectsFor: (call) => call("/api/projects"),
    systemRpc: (path, _method, _body, user) => rpc({ user }, path) });
  const request = (method, path, zip) => apps(Object.assign(Readable.from(zip ? [zip] : []), {
    method, user: "owner", headers: zip ? { "content-type": "application/zip" } : {},
  }), new URL(path, "http://localhost"), path);
  const shape = (properties = {}) => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });
  const fields = shape({ title: { type: "string", maxLength: 50, minLength: 1 } });
  const output = shape({ total: { type: "integer", minimum: 0, maximum: 100 } });
  const declarations = [
    { name: "read_rows", description: "List records", access: "read", input: shape(), output },
    { name: "add_row", description: "Add a record", access: "write", input: fields, draft: fields, output },
  ];
  const backend = `function handle() { return {status:200,data:{}}; }
    function handleTool({ tool, phase, input, state, userId }) {
      const total = state?.total ?? 0;
      if (phase === 'authorize') return {allowed: tool === 'read_rows' || userId !== 'reader'};
      if (phase === 'prepare') return {status: 200, data: {title: input.title.trim()}, state: {total: 90}};
      if (phase === 'read') return {status: 200, data: {total}, state: {total: 91}};
      return {status: 201, data: {total: total + 1}, state: {total: total + 1},
        records: [{id: input.title === 'bad link' ? 'https://example.invalid' : 'row-' + (total + 1), label: input.title}]};
    }`;
  const install = (id, method = "PUT", suffix = "") => request(method, `/api/projects/alpha/bundled-apps/${id}${suffix}`);
  const importZip = (zip) => request("POST", "/api/project-app-packages", zip);
  const scope = { projectId: "alpha", createdAt, agentId: "default_agent", agentCreatedAt: createdAt,
    sessionId: "session-test", userId: "member" };
  const owner = { ...scope, userId: "owner" };
  const invoke = (operation, { as = scope, appId, binding, input, call } = {}) =>
    tools({ scope: as, operation, appId, binding, input, call });

  assert.equal((await importZip(archive("1.0.0", backend, "legacy"))).status, 201);
  await install("legacy");
  assert.deepEqual((await invoke("list")).data, []);
  assert.equal((await importZip(archive("1.0.0", undefined, "broken", declarations))).status, 400);
  assert.equal((await importZip(archive("1.0.0", backend, "invalid", [{ ...declarations[0], endpoint: "https://example.invalid" }]))).status, 400);
  assert.equal((await importZip(archive("1.0.0", backend, "sample", declarations))).status, 201);
  await install("sample");
  assert.deepEqual((await invoke("list")).data, []);
  assert.equal((await invoke("select", { appId: "sample" })).data.error.code, "app_authorization_required");
  assert.equal((await invoke("grant", { appId: "sample" })).status, 403);
  assert.equal((await invoke("grant", { as: owner, appId: "legacy" })).status, 404);
  assert.equal((await invoke("grant", { as: owner, appId: "sample" })).status, 200);
  const selection = (await invoke("select", { appId: "sample" })).data;
  await invoke("grant", { as: owner, appId: "sample" });
  assert.deepEqual((await invoke("select", { appId: "sample" })).data, selection);
  assert.deepEqual((await invoke("list", { as: { ...scope, agentId: "other_agent" } })).data, []);
  assert.deepEqual((await invoke("list", { as: { ...scope, agentCreatedAt: "replacement" } })).data, []);
  const [read, write] = (await invoke("list")).data.map((tool) => tool.binding);
  assert.equal((await invoke("list", { as: { ...scope, userId: "reader" } })).data.length, 1);
  assert.equal((await invoke("list", { as: { ...scope, userId: "outsider" } })).status, 404);
  assert.equal((await invoke("read", { as: { ...scope, projectId: "beta" }, binding: read, input: {} })).status, 404);
  assert.equal((await invoke("prepare", { binding: write, input: { title: "test", projectId: "beta" } })).status, 400);
  const draft = await invoke("prepare", { binding: write, input: { title: "  Check  " } });
  assert.deepEqual(draft.data.fields, { title: "Check" });
  assert.equal(existsSync(join(root, "projects", "alpha", "bundled-apps", "sample")), false);
  assert.deepEqual((await invoke("read", { binding: read, input: {} })).data.result, { total: 0 });
  assert.equal((await invoke("write", { as: { ...scope, userId: "reader" }, binding: write, input: draft.data.fields, call: "a" })).status, 403);
  assert.equal((await invoke("write", { binding: write, input: { title: "bad link" }, call: "b" })).status, 500);
  const commit = () => invoke("write", { binding: write, input: draft.data.fields, call: "reviewed" });
  const [one, two] = await Promise.all([commit(), commit()]);
  assert.deepEqual(one, two);
  assert.deepEqual(one.data, { result: { total: 1 }, links: [{ id: "row-1", label: "Check", href: "/project-apps/alpha/sample?record=row-1" }] });
  assert.deepEqual((await invoke("read", { binding: read, input: {} })).data.result, { total: 1 });
  assert.equal((await invoke("revoke", { appId: "sample" })).status, 403);
  assert.equal((await invoke("revoke", { as: owner, appId: "sample" })).status, 200);
  assert.equal((await commit()).status, 404);
  assert.equal((await invoke("grant", { as: owner, appId: "sample" })).status, 200);
  assert.equal((await commit()).status, 404);
  assert.deepEqual((await invoke("list", { as: { ...scope, selection } })).data, []);
  const afterRegrant = (await invoke("list")).data[1].binding;
  const replayAfterMembershipChange = () => invoke("write", { binding: afterRegrant, input: draft.data.fields, call: "reviewed" });
  members = members.filter((user) => user !== "member");
  assert.equal((await replayAfterMembershipChange()).status, 404);
  members.push("member");
  grant = "2026-12-01T01:00:00Z";
  assert.equal((await replayAfterMembershipChange()).status, 404);
  const [beforeToggleRead, beforeToggleWrite] = (await invoke("list")).data.map((tool) => tool.binding);
  await install("sample", "DELETE", "/enabled");
  assert.equal((await invoke("write", { binding: beforeToggleWrite, input: draft.data.fields, call: "disabled" })).status, 404);
  await install("sample", "PUT", "/enabled");
  assert.equal((await invoke("read", { binding: beforeToggleRead, input: {} })).status, 404);
  const newBinding = (await invoke("list")).data[1].binding;
  await install("sample", "DELETE");
  assert.equal((await invoke("write", { binding: newBinding, input: draft.data.fields, call: "stale" })).status, 404);
  await install("sample");
  assert.deepEqual((await invoke("list")).data, []);
});
