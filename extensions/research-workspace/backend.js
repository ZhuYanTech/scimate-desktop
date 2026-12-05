const defaultStages = ["proposal", "design", "execution", "review", "archive"];
const itemTypes = ["task", "milestone", "output"];
const states = ["todo", "active", "done"];
const result = (status, data) => ({ status, data });
const fail = (status, code, message) =>
  result(status, { error: { code, message } });

class InputError extends Error {}
function check(condition, message) {
  if (!condition) throw new InputError(message);
}

function field(value, limit, required = false) {
  check(typeof value === "string", "字段格式错误。");
  const text = value.trim();
  check(
    text.length <= limit && (!required || text.length > 0),
    "请检查必填内容和字段长度。",
  );
  return text;
}

function initialState() {
  return {
    revision: 0,
    stages: defaultStages.map((id) => ({ id, name: "" })),
    currentStage: defaultStages[0],
    history: [],
    items: [],
  };
}

function stageExists(state, id) {
  check(
    state.stages.some((stage) => stage.id === id),
    "阶段不存在。",
  );
}

function makeItem(body, state, members, existing) {
  const type = existing?.type ?? body.type;
  check(itemTypes.includes(type), "记录类型无效。");
  const title = field(body.title, 160, true);
  const description = field(body.description, 4000, type === "task");
  const link = field(body.link, 2000);
  if (link) {
    check(
      isWebUrl(link),
      "引用链接须使用 http 或 https。",
    );
  }
  check(description || link, "请填写交付物、产出说明或引用链接。");
  stageExists(state, body.stage);
  const status = type === "output" ? "done" : body.status;
  check(states.includes(status), "状态无效。");
  const assignee = type === "task" ? field(body.assignee, 200) : "";
  check(
    !assignee ||
      members.some((user) => user.userId === assignee) ||
      assignee === existing?.assignee,
    "负责人须为当前项目成员。",
  );
  const due = type === "output" ? "" : field(body.due, 10);
  if (due) {
    const parsed = new Date(due + "T00:00:00Z");
    check(
      /^\d{4}-\d\d-\d\d$/.test(due) &&
        !Number.isNaN(parsed.valueOf()) &&
        parsed.toISOString().slice(0, 10) === due,
      "截止日期无效。",
    );
  }
  return {
    id: existing?.id ?? randomUUID(),
    type,
    title,
    description,
    link,
    stage: body.stage,
    status,
    assignee,
    due,
    updatedAt: new Date().toISOString(),
  };
}

function mutate(state, path, body, members, userId) {
  if (path === "/brief") {
    state.brief = {
      question: field(body.question, 1000, true),
      plan: field(body.plan, 4000),
    };
  } else if (path === "/stages") {
    const name = field(body.name, 80, true);
    check(!state.stages.some((stage) => stage.name === name), "阶段名称重复。");
    // Insert the custom stage just after the active stage, keeping the rest of the plan intact.
    const index = state.stages.findIndex(
      (stage) => stage.id === state.currentStage,
    );
    state.stages.splice(index + 1, 0, { id: randomUUID(), name });
  } else if (path === "/current-stage") {
    stageExists(state, body.stage);
    check(state.currentStage !== body.stage, "所选阶段已经是当前阶段。");
    const note = field(body.note, 1200, true);
    state.history.push({
      from: state.currentStage,
      to: body.stage,
      note,
      userId,
      at: new Date().toISOString(),
    });
    state.currentStage = body.stage;
  } else if (path === "/items") {
    state.items.unshift(makeItem(body, state, members));
  } else {
    const index = state.items.findIndex(
      (item) => item.id === path.slice("/items/".length),
    );
    if (index < 0) return fail(404, "missing_item", "记录不存在。");
    state.items[index] = makeItem(body, state, members, state.items[index]);
  }
}

// Executed in a fresh QuickJS realm. State is committed only on a successful write.
function handle({ method, path, body, state, project, members, userId }) {
  const read = method === "GET" && path === "/";
  const create = method === "POST" && ["/items", "/stages", "/current-stage"].includes(path);
  const update = method === "PUT" && (/^\/items\/[\w-]+$/.test(path) || path === "/brief");
  if (!read && !create && !update) return fail(404, "not_found", "应用接口不存在。");
  const board = state ?? initialState();
  if (!read) {
    if (board.revision !== body.revision) return fail(409, "stale_revision", "项目已更新。请重新载入后保存。");
    try {
      const error = mutate(board, path, body, members, userId);
      if (error) return error;
      board.revision++;
    } catch (error) {
      if (error instanceof InputError) return fail(400, "invalid_input", error.message);
      throw error;
    }
  }
  return {
    status: create && path !== "/current-stage" ? 201 : 200,
    data: { ...board, members, projectName: project.name || project.projectId },
    ...(read ? {} : { state: board }),
  };
}
