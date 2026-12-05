import { realpathSync, lstatSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  loadEngine,
  evaluateApp,
} from "../../penguin-local/project-app-engine.mjs";

export const failure = (status, code, message) => ({
  status,
  data: { error: { code, message } },
});

export async function readBytes(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const part of req) {
    const chunk = Buffer.from(part);
    size += chunk.length;
    if (size > limit)
      throw Object.assign(
        new Error("File or request exceeds the size limit."),
        { status: 413 },
      );
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

// Only these JSON values enter the guest. Native RPC, database handles, paths and cookies stay here.
export async function projectAppPrincipal(project, rpc, userId) {
  const { projectId } = project;
  const roster = await rpc(
    "/api/projects/" + encodeURIComponent(projectId) + "/members",
  );
  let members;
  const desktop = roster.data?.error?.code === "desktop_single_user";
  if (roster.status === 200)
    members = roster.data.members.map(({ userId, role }) => ({ userId, role }));
  else if (desktop) members = [{ userId: project.ownerUserId, role: "owner" }];
  else return roster;
  const me = userId ? { status: 200, data: { user: { userId } } } : desktop
    ? { status: 200, data: { user: { userId: project.ownerUserId } } }
    : await rpc("/api/me");
  if (me.status !== 200) return me;
  const actor = me.data.user.userId;
  const membership = desktop ? project.createdAt : roster.data.members.find((member) => member.userId === actor)?.createdAt;
  return { membership, context: {
    members,
    userId: actor,
    project: {
      projectId,
      name: project.name,
      role: project.role,
      createdAt: project.createdAt,
    },
  } };
}

export async function runProjectApp(app, { req, path, project, rpc, dataDir }) {
  let body = null;
  if (req.method !== "GET") {
    try {
      body = JSON.parse((await readBytes(req, 32768)).toString());
      if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
    } catch (error) {
      return failure(error.status ?? 400, "invalid_input", "Invalid request body.");
    }
  }
  const principal = await projectAppPrincipal(project, rpc);
  if (!principal.context) return principal;
  const engine = await loadEngine();
  return withAppState(app, { project, dataDir, write: req.method !== "GET" }, (state) =>
    evaluateApp(engine, app.code, { ...principal.context, method: req.method, path, body, state }));
}

export function withAppState(app, { project, dataDir, write, receipt }, operate) {
  const key = [project.projectId, String(project.createdAt)];
  const file = join(dataDir, app.storage.file);
  // SQLite follows links for databases and journals. Refuse redirected app storage.
  const directory = lstatSync(dataDir, { throwIfNoEntry: false });
  if (
    (directory && realpathSync(dataDir) !== resolve(dataDir)) ||
    basename(file) !== app.storage.file ||
    ["", "-journal", "-wal", "-shm"].some((ext) =>
      lstatSync(file + ext, { throwIfNoEntry: false })?.isSymbolicLink(),
    )
  ) {
    return failure(
      409,
      "invalid_app_storage",
      "Invalid application storage directory.",
    );
  }
  let db;
  try {
    const existing = lstatSync(file, { throwIfNoEntry: false });
    if (write || existing) db = new DatabaseSync(file, { readOnly: !write });
    const table = '"' + app.storage.table + '"'; // Restricted SQL identifier in the validated manifest.
    db?.exec("PRAGMA busy_timeout=3000");
    if (write) {
      db.exec("BEGIN IMMEDIATE");
      db.exec(`CREATE TABLE IF NOT EXISTS ${table} (project TEXT, created TEXT, state TEXT NOT NULL, PRIMARY KEY(project,created))`);
    } else db?.exec("BEGIN");
    const hasTable = write || db?.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(app.storage.table);
    const row = hasTable && db.prepare(`SELECT state FROM ${table} WHERE project=? AND created=?`).get(...key);
    let prior;
    if (receipt) {
      db.exec(`CREATE TABLE IF NOT EXISTS scimate_tool_receipts (
        call TEXT PRIMARY KEY, draft TEXT NOT NULL, result TEXT NOT NULL, committed_at TEXT NOT NULL
      )`);
      prior = db.prepare("SELECT draft,result FROM scimate_tool_receipts WHERE call=?").get(receipt.key);
      if (prior && prior.draft !== receipt.draft)
        return failure(409, "app_tool_receipt_conflict", "Approval does not match the committed draft.");
    }
    const reply = operate(row ? JSON.parse(row.state) : null, prior && JSON.parse(prior.result));
    if (
      !Number.isInteger(reply.status) ||
      reply.status < 200 ||
      reply.status > 599 ||
      reply.data === undefined
    ) {
      throw new Error("Invalid application response.");
    }
    if (
      reply.state !== undefined &&
      reply.status < 300 &&
      write && !prior
    ) {
      const state = JSON.stringify(reply.state);
      if (Buffer.byteLength(state) > 4 * 1024 * 1024)
        return failure(
          413,
          "state_too_large",
          "Application state exceeds its quota.",
        );
      db.prepare(
        `INSERT INTO ${table} VALUES(?,?,?) ON CONFLICT(project,created) DO UPDATE SET state=excluded.state`,
      ).run(...key, state);
    }
    if (receipt && !prior && reply.status < 300)
      db.prepare("INSERT INTO scimate_tool_receipts VALUES (?,?,?,?)")
        .run(receipt.key, receipt.draft, JSON.stringify(reply.data), new Date().toISOString());
    db?.exec("COMMIT");
    return { status: reply.status, data: reply.data };
  } catch {
    return failure(
      500,
      "application_failed",
      "Application backend failed to handle the request.",
    );
  } finally {
    db?.close();
  }
}
