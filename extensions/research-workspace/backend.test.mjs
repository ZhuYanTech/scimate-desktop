import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { readFileSync, realpathSync } from "node:fs";
import { runProjectApp } from "../../app/gateway/project-app-runtime.mjs";
const app = {code: readFileSync(new URL("./backend.js", import.meta.url), "utf8"),storage:{file:"research.sqlite",table:"boards"}};
const handle = ctx => runProjectApp(app,{...ctx,dataDir:realpathSync(ctx.dataDir)});

function fixture(t) {
  const dataDir = mkdtempSync(join(tmpdir(), "research-board-"));
  t.after(() => rmSync(dataDir, { recursive: true, force: true }));
  const project = { projectId: "review", createdAt: 42, ownerUserId: "owner" };
  const members = [
    { userId: "owner", role: "owner" },
    { userId: "reviewer", role: "member" },
  ];
  const rpc = async (path) => {
    if (path === "/api/me")
      return { status: 200, data: { user: { userId: "reviewer" } } };
    assert.equal(path, "/api/projects/review/members");
    return { status: 200, data: { members } };
  };
  return (path = "/", method = "GET", body = {}, context = {}) =>
    handle({
      path,
      req: Object.assign(Readable.from([JSON.stringify(body)]), { method }),
      project,
      projectId: project.projectId,
      rpc,
      dataDir,
      ...context,
    });
}
const task = {
  type: "task",
  title: "核对资料来源",
  description: "记录条目与来源链接",
  stage: "review",
  status: "todo",
  assignee: "reviewer",
  due: "2026-12-18",
  link: "",
};
test("stage transitions, dated assignments and artifacts survive reopening", async (t) => {
  const request = fixture(t);
  assert.equal((await request()).data.currentStage, "proposal");
  const custom = await request("/stages", "POST", {
    revision: 0,
    name: "范围核对",
  });
  const stage = custom.data.stages[1].id;
  const move = await request("/current-stage", "POST", {
    revision: 1,
    stage,
    note: "已列出待复核的公开目录。",
  });
  assert.equal(move.data.history[0].userId, "reviewer");
  assert.equal(move.data.history[0].from, "proposal");
  const created = await request("/items", "POST", {
    ...task,
    revision: 2,
    stage,
  });
  const id = created.data.items[0].id;
  assert.equal(created.status, 201);
  assert.equal(
    (
      await request("/items/" + id, "PUT", {
        ...task,
        revision: 3,
        stage,
        status: "active",
      })
    ).status,
    200,
  );
  for (const [i, type] of ["milestone", "output"].entries()) {
    assert.equal(
      (
        await request("/items", "POST", {
          ...task,
          revision: i + 4,
          type,
          description: "",
          link: "https://example.org/source",
        })
      ).status,
      201,
    );
  }
  const { data } = await request();
  assert.equal(data.items.length, 3);
  assert.equal(data.items.find((item) => item.id === id).status, "active");
  assert.equal(data.currentStage, stage);
  assert.equal(data.revision, 6);
  const brief = {
    question: "哪些字段应保留出处？",
    plan: "对照公开的引用说明逐项记录。",
  };
  assert.equal(
    (await request("/brief", "PUT", { revision: 6, ...brief })).status,
    200,
  );
  assert.deepEqual((await request()).data.brief, brief);
  assert.equal(
    (
      await request(
        "/",
        "GET",
        {},
        { project: { createdAt: 43, ownerUserId: "owner" } },
      )
    ).data.items.length,
    0,
  );
});
test("invalid updates and simultaneous revisions preserve saved data", async (t) => {
  const request = fixture(t);
  for (const patch of [
    { stage: "other" },
    { assignee: "outsider" },
    { due: "2026-02-30" },
    { link: "javascript:alert(1)" },
    { type: "milestone", description: "" },
  ]) {
    assert.equal(
      (await request("/items", "POST", { ...task, ...patch, revision: 0 }))
        .status,
      400,
    );
  }
  const writes = await Promise.all(
    [1, 2].map(() => request("/items", "POST", { ...task, revision: 0 })),
  );
  assert.deepEqual(writes.map((r) => r.status).sort(), [201, 409]);
  assert.equal((await request()).data.items.length, 1);
});
test("membership failures propagate; desktop single-user roster uses real owner", async (t) => {
  const request = fixture(t);
  const denied = { status: 403, data: { error: { code: "forbidden" } } };
  assert.deepEqual(
    await request("/", "GET", {}, { rpc: async () => denied }),
    denied,
  );
  const desktop = await request(
    "/",
    "GET",
    {},
    {
      rpc: async () => ({
        status: 403,
        data: { error: { code: "desktop_single_user" } },
      }),
    },
  );
  assert.deepEqual(desktop.data.members, [{ userId: "owner", role: "owner" }]);
});
