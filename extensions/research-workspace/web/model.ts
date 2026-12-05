export type Kind = "task" | "milestone" | "output";
export type Status = "todo" | "active" | "done";
export interface Stage {
  id: string;
  name: string;
}
export interface Item {
  id: string;
  type: Kind;
  title: string;
  description: string;
  link: string;
  stage: string;
  status: Status;
  assignee: string;
  due: string;
  updatedAt: string;
}
export interface Board {
  projectName: string;
  brief?: { question: string; plan: string };
  revision: number;
  currentStage: string;
  stages: Stage[];
  items: Item[];
  members: { userId: string; role: string }[];
  history: {
    from: string;
    to: string;
    at: string;
    note: string;
    userId: string;
  }[];
}
const zh = {
  overview: "总览",
  nextTask: "下一项任务",
  nextMilestone: "下一项交付",
  trajectory: "阶段轨迹",
  startQuestion: "写下研究问题",
  blankQuestion: "这个项目想回答什么问题？",
  blankPlan: "记录研究问题与方案，再为当前阶段安排任务。",
  noNextTask: "当前阶段没有待办任务。",
  noNextMilestone: "当前阶段尚无待交付的里程碑。",
  sectionNav: "科研工作区",
  clearFilter: "清除筛选",
  allRecords: "查看全部",
  noMatch: "没有符合筛选条件的记录。",
  saved: "已保存",
  overdue: "已逾期",
  today: "今天截止",
  changeStatus: "更改状态",
  close: "关闭",
  recordCount: "条记录",
  emptyTask: "给项目成员安排一项任务，写明要交付的内容。",
  emptyMilestone: "约定这一阶段要交付什么，以及何时验收。",
  emptyOutput: "记录已经形成的产出，可附上文件或资料链接。",
  allHistory: "查看全部记录",
  lessHistory: "收起记录",
  openPlan: "展开研究设计",
  collapseBrief: "收起研究设计",
  discard: "载入最新记录",

  name: "科研项目",
  brief: "研究问题与方案",
  editBrief: "编辑研究设计",
  question: "研究问题",
  plan: "研究方案",
  activeStage: "当前阶段",
  advance: "变更阶段",
  addStage: "新增阶段",
  stageName: "阶段名称",
  reason: "变更依据",
  destination: "目标阶段",
  history: "阶段变更记录",
  noHistory: "尚无阶段变更。",
  stages: {
    proposal: "立项",
    design: "研究设计",
    execution: "执行",
    review: "分析与复核",
    archive: "成果及归档",
  } as Record<string, string>,
  kind: { task: "任务", milestone: "里程碑", output: "产出记录" },
  status: { todo: "待开始", active: "进行中", done: "已完成" },
  add: { task: "新建任务", milestone: "新建里程碑", output: "登记产出" },
  edit: { task: "编辑任务", milestone: "编辑里程碑", output: "编辑产出" },
  stage: "阶段",
  state: "状态",
  allStages: "全部阶段",
  allStates: "全部状态",
  unfinished: "未完成",
  none: {
    task: "此视图暂无任务。",
    milestone: "此视图暂无里程碑。",
    output: "此视图暂无产出记录。",
  },
  title: "名称",
  assignee: "负责人",
  unassigned: "未指派",
  due: "截止日期",
  unscheduled: "未设截止日期",
  description: { task: "交付说明", milestone: "交付物", output: "产出说明" },
  link: "引用链接",
  reference: "打开引用",
  updated: "最近更新",
  statusConflict: "项目已更新，状态更改未保存。请核对最新记录后重试。",
  conflict:
    "项目已有新修改。你可以先复制未保存的内容，再选择「载入最新记录」。",
  evidence: "交付物或引用链接至少填写一项。",
  save: "保存",
  cancel: "取消",
  retry: "重新载入",
  loading: "正在读取科研记录…",
  unavailable: "无法读取科研记录。",
  failed: "保存失败，请重试。",
  former: "已离开项目",
};
const en: typeof zh = {
  overview: "Overview",
  nextTask: "Next task",
  nextMilestone: "Next delivery",
  trajectory: "Project stages",
  startQuestion: "Set research question",
  blankQuestion: "What question will this project answer?",
  blankPlan: "Define the question and plan, then assign work for this stage.",
  noNextTask: "No open tasks in this stage.",
  noNextMilestone: "No outstanding milestones in this stage.",
  sectionNav: "Research workspace",
  clearFilter: "Clear filters",
  allRecords: "View all",
  noMatch: "No records match these filters.",
  saved: "Saved",
  overdue: "Overdue",
  today: "Due today",
  changeStatus: "Change status",
  close: "Close",
  recordCount: "records",
  emptyTask:
    "Assign a task and describe what the project member should deliver.",
  emptyMilestone: "Define a deliverable and when it should be reviewed.",
  emptyOutput: "Record an output and link to its source or file.",
  allHistory: "View all changes",
  lessHistory: "Show latest change",
  openPlan: "Expand research design",
  collapseBrief: "Collapse research design",
  discard: "Load latest record",

  name: "Research project",
  brief: "Research question and plan",
  editBrief: "Edit research design",
  question: "Research question",
  plan: "Research plan",
  activeStage: "Current stage",
  advance: "Change stage",
  addStage: "Add stage",
  stageName: "Stage name",
  reason: "Reason for change",
  destination: "New stage",
  history: "Stage history",
  noHistory: "No stage changes yet.",
  stages: {
    proposal: "Proposal",
    design: "Research design",
    execution: "Execution",
    review: "Analysis and review",
    archive: "Outputs and archive",
  },
  kind: { task: "Tasks", milestone: "Milestones", output: "Outputs" },
  status: { todo: "To do", active: "In progress", done: "Done" },
  add: {
    task: "Add task",
    milestone: "Add milestone",
    output: "Record output",
  },
  edit: {
    task: "Edit task",
    milestone: "Edit milestone",
    output: "Edit output",
  },
  stage: "Stage",
  state: "Status",
  allStages: "All stages",
  allStates: "All statuses",
  unfinished: "Unfinished",
  none: {
    task: "No tasks in this view.",
    milestone: "No milestones in this view.",
    output: "No outputs in this view.",
  },
  title: "Title",
  assignee: "Assignee",
  unassigned: "Unassigned",
  due: "Due date",
  unscheduled: "No due date",
  description: {
    task: "Expected delivery",
    milestone: "Deliverable",
    output: "Output description",
  },
  link: "Reference URL",
  reference: "Open reference",
  updated: "Updated",
  statusConflict:
    "The project changed. Review the latest record and try the status update again.",
  conflict:
    "The project has changed. Copy any unsaved text, then choose “Load latest record”.",
  evidence: "Enter a deliverable or a reference URL.",
  save: "Save",
  cancel: "Cancel",
  retry: "Reload",
  loading: "Loading research records…",
  unavailable: "Could not load research records.",
  failed: "Could not save. Try again.",
  former: "Former member",
};
export const copy = { zh, en };
export type Copy = typeof zh;
export const stageName = (stage: Stage, t: Copy) =>
  stage.name || t.stages[stage.id] || stage.id;
export const kinds: Kind[] = ["task", "milestone", "output"];
export const statuses: Status[] = ["todo", "active", "done"];

export type Editor =
  | { mode: "addStage" | "advance" | "editBrief" }
  | { mode: "item"; kind: Kind; item?: Item };
