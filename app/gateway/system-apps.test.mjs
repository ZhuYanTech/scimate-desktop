import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { reservedApp, systemAppPolicy } from "./system-apps.mjs";

test("activation is durable, covers native management requests and preserves session services", async (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const rpc = async (req) =>
    req.signedIn
      ? { status: 200, data: { user: { isAdmin: req.admin }, projects:[{projectId:"current"}] } }
      : { status: 401 };
  const route = systemAppPolicy(db, rpc);
  const admin = { signedIn: true, admin: true },
    member = { signedIn: true };
  const toggle = "/api/system-apps/session-tools-terminal/enabled";
  assert.equal(
    (await route({ ...member, method: "DELETE" }, toggle)).status,
    403,
  );
  assert.equal(
    (await route({ ...admin, method: "DELETE" }, toggle)).status,
    200,
  );
  const resumed = systemAppPolicy(db, rpc);
  const directory = "/api/terminals/projects/current/session-resources";
  assert.equal((await resumed({ method: "GET" }, directory)).status, 401);
  assert.equal(
    (await resumed({ ...member, method: "GET" }, directory)).status,
    409,
  );
  assert.equal(
    await resumed(
      { ...member, method: "GET" },
      "/api/terminals/sessions/session",
    ),
    undefined,
  );
  assert.equal(
    (await resumed({ ...admin, method: "PUT" }, toggle)).status,
    200,
  );
  assert.equal(
    await resumed({ ...member, method: "GET" }, directory),
    undefined,
  );
});

test("the Task Manager page is a protected system installation with a host-wide switch", async (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const rpc = async (req) => ({
    status: 200,
    data: { user: { isAdmin: req.admin }, projects: [{ projectId: "current" }] },
  });
  const route = systemAppPolicy(db, rpc);
  const path = "/api/system-apps/tasks";
  assert.equal(reservedApp("tasks"), true);
  assert.equal((await route({ method: "GET" }, path)).data.enabled, true);
  assert.equal((await route({ method: "DELETE" }, path + "/enabled")).status, 403);
  const archive = "/api/projects/current/agents/system_agent/workbenches/tasks/archive";
  assert.equal((await route({ method: "GET", admin: true }, archive)).status, 403);
  await route({ method: "DELETE", admin: true }, path + "/enabled");
  const reopened = systemAppPolicy(db, rpc);
  assert.equal((await reopened({ method: "GET" }, path)).status, 409);
  await reopened({ method: "PUT", admin: true }, path + "/enabled");
  assert.equal((await reopened({ method: "GET" }, path)).data.enabled, true);
});
