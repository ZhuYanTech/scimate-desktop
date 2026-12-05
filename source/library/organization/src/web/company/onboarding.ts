import { readSetup, saveSetup, type SetupState, type SetupStep } from "./onboarding-api";
import {
  S,
  BRAND_LOGO_URL,
  useLocale,
  ApiError,
  apiErrorText,
} from "@prismshadow/penguin-web/internal";
import { createElement as h, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Button, GlyphIcon, ICONS, Input, NoticeStrip, Segmented, Textarea } from "@prismshadow/penguin-ui";
import { WorkspaceSelect } from "@prismshadow/penguin-library-workspace/web/workspace-select";

const setupCopy = {
  zh: {
    title: "设置工作台", profile: "个人资料", mode: "使用模式", organization: "组织信息", review: "确认设置",
    profileHelp: "填写你在工作台上的称呼。", modeHelp: "选择首次进入的模式。完成设置后可以在侧栏随时切换。",
    organizationHelp: "填写组织资料，并选择项目文件存放的位置。", reviewHelp: "核对资料后进入工作台。",
    displayName: "称呼", role: "角色（选填）", goals: "使用目标（选填）", orgName: "组织名称", orgId: "组织 ID",
    orgIdHint: "2–64 个字符，以小写字母开头，可用小写字母、数字和下划线。", mission: "组织目标",
    workspace: "组织工作区", autoDirectory: "自动创建工作区", personal: "个人模式", shared: "组织模式",
    personalHelp: "使用个人对话、智能体和应用。", sharedHelp: "管理组织项目、成员和共享资源。",
    next: "下一步", back: "上一步", finish: "完成设置", saving: "正在保存…", loading: "正在读取设置…",
    retry: "重试", progress: (step: number, total: number) => `第 ${step} 步 / 共 ${total} 步`,
  },
  en: {
    title: "Set up your workspace", profile: "Profile", mode: "Workspace mode", organization: "Organization", review: "Review",
    profileHelp: "Choose the name you’ll use in the workspace.", modeHelp: "Choose which mode to open first. Switch modes anytime from the sidebar.",
    organizationHelp: "Enter your organization details and choose where to store project files.", reviewHelp: "Review your details before opening the workspace.",
    displayName: "Display name", role: "Role (optional)", goals: "Goals (optional)", orgName: "Organization name", orgId: "Organization ID",
    orgIdHint: "Use 2–64 characters. Start with a lowercase letter and use lowercase letters, digits or underscores.", mission: "Organization goal",
    workspace: "Organization workspace", autoDirectory: "Create a workspace automatically", personal: "Personal", shared: "Organization",
    personalHelp: "Use your own conversations, agents and apps.", sharedHelp: "Manage projects, members and shared resources.",
    next: "Continue", back: "Back", finish: "Finish setup", saving: "Saving…", loading: "Loading setup…",
    retry: "Try again", progress: (step: number, total: number) => `Step ${step} of ${total}`,
  },
};

export function OnboardingGate({ children }: {children: ReactNode}) {
  const { locale, setLang } = useLocale();
  const copy = setupCopy[locale];
  const [state, setState] = useState<SetupState>();
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const requestLock = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);

  function adopt(next: SetupState) {
    setState(next);
    setDraft(next.profile);
  }

  useEffect(() => {
    let active = true;
    void readSetup().then(next => { if (active) adopt(next); }).catch(reason => { if (active) setError(reason); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (state?.step && !state.complete) {
      document.title = `${copy.title} · ${S.appName}`;
      heading.current?.focus();
    }
  }, [state?.step, copy.title]);

  if (state?.complete) return children;
  const step = state?.step === "complete" ? "review" : state?.step ?? "profile";
  const steps: SetupStep[] = draft.mode === "organization" ? ["profile", "mode", "organization", "review"] : ["profile", "mode", "review"];
  const stepIndex = steps.indexOf(step);
  const set = (key: string, value: string) => setDraft(previous => ({ ...previous, [key]: value }));
  const textProps = (key: string) => ({ value: draft[key] ?? "", disabled: busy, size: "base" as const, onChange: (event: { target: { value: string } }) => set(key, event.target.value) });

  async function request(action?: "next" | "back" | "draft" | "finish") {
    if (requestLock.current) return false;
    requestLock.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const next = action ? await saveSetup(step, action, draft) : await readSetup();
      if (next.complete && action) {
        window.location.replace(next.destination === "/org" ? "/org" : "/chat");
        return true;
      }
      adopt(next);
      return true;
    } catch (reason) {
      setError(reason);
      return false;
    } finally {
      requestLock.current = false;
      setBusy(false);
    }
  }

  const language = async (value: "zh" | "en") => {
    if (value === locale || busy) return;
    if (!state?.canEdit || await request("draft")) setLang(value);
  };
  const changedElsewhere = error instanceof ApiError && error.code === "setup_step_changed";
  const reviewRows = [
    [copy.displayName, draft.displayName], [copy.role, draft.role], [copy.goals, draft.goals],
    [copy.mode, draft.mode === "organization" ? copy.shared : copy.personal],
    ...(draft.mode === "organization" ? [[copy.orgName, draft.orgName], [copy.orgId, draft.orgId], [copy.mission, draft.mission], [copy.workspace, draft.workspace || copy.autoDirectory]] : []),
  ];

  return h("div", { className: "flex h-dvh flex-col overflow-auto bg-surface text-fg", style: { paddingTop: "var(--window-band-height, 0px)" } },
    h("header", { className: "flex items-center justify-between gap-4 border-b border-line-muted px-6 py-3" },
      h("span", { className: "flex items-center gap-2 font-semibold" }, h("img", { src: BRAND_LOGO_URL, alt: "", width: 24, height: 24 }), S.appName),
      h(Segmented<"zh" | "en">, { value: locale, options: [{ value: "zh", label: "中文" }, { value: "en", label: "English" }], onChange: language })),
    h("main", { className: "mx-auto w-full max-w-xl px-6 py-8 sm:py-12" },
      h("h1", { className: "text-2xl font-semibold tracking-tight" }, copy.title),
      state && h("nav", { className: "mt-5 border-b border-line-muted pb-5", "aria-label": copy.progress(stepIndex + 1, steps.length) },
        h("ol", { className: "flex flex-wrap gap-x-5 gap-y-2" }, ...steps.map((item, index) => h("li", {
          key: item, "aria-current": item === step ? "step" : undefined,
          className: `flex items-center gap-2 text-sm ${item === step ? "font-semibold text-fg" : "text-fg-muted"}`,
        }, index < stepIndex ? h(GlyphIcon, { d: ICONS.check, size: 16 }) : h("span", { "aria-hidden": true, className: "tabular-nums" }, index + 1), copy[item])))),
      error !== undefined && h(NoticeStrip, { tone: "attention", className: "mt-4" },
        h("span", { role: "alert" }, apiErrorText(error)),
        (!state || changedElsewhere) && h(Button, { size: "sm", onClick: () => void request() }, copy.retry)),
      !state && error === undefined && h("p", { className: "mt-6 text-sm text-fg-muted", role: "status" }, copy.loading),
      state && h("form", { className: "mt-6", "aria-busy": busy, onSubmit: (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        void request(step === "review" ? "finish" : "next");
      } },
        h("h2", { ref: heading, tabIndex: -1, className: "text-lg font-semibold" }, copy[step]),
        h("p", { className: "mt-1 text-sm text-fg-muted" }, copy[`${step}Help`]),
        h("div", { key: step, className: "mt-5 space-y-4" },
          step === "profile" && [
            h(Input, { key: "displayName", label: copy.displayName, required: true, maxLength: 32, ...textProps("displayName") }),
            h(Input, { key: "role", label: copy.role, maxLength: 100, ...textProps("role") }),
            h(Textarea, { key: "goals", label: copy.goals, maxLength: 1000, rows: 3, ...textProps("goals") }),
          ],
          step === "mode" && h("fieldset", { className: "space-y-3", "aria-label": copy.mode, disabled: busy }, ...([
            ["personal", copy.personal, copy.personalHelp, ICONS.users],
            ["organization", copy.shared, copy.sharedHelp, ICONS.building],
          ] as const).map(([value, title, description, glyph]) => h("label", {
            key: value,
            className: `flex cursor-pointer items-start gap-3 rounded-md border p-4 ${draft.mode === value ? "border-line-emphasis bg-control" : "border-line-muted"}`,
          }, h("input", { type: "radio", name: "workspace-mode", value, required: true, checked: draft.mode === value, onChange: () => set("mode", value), className: "mt-1" }),
            h(GlyphIcon, { d: glyph, size: 18 }), h("span", { className: "min-w-0" }, h("span", { className: "block text-sm font-semibold" }, title),
              h("span", { className: "mt-1 block text-sm text-fg-muted" }, description))))),
          step === "organization" && [
            h(Input, { key: "orgName", label: copy.orgName, required: true, maxLength: 100, ...textProps("orgName") }),
            h(Input, { key: "orgId", label: copy.orgId, required: true, maxLength: 64, pattern: "[a-z][a-z0-9_]{1,63}", hint: copy.orgIdHint, ...textProps("orgId") }),
            h(Textarea, { key: "mission", label: copy.mission, required: true, rows: 3, maxLength: 1000, ...textProps("mission") }),
            h("div", { key: "workspace" }, h("p", { className: "mb-2 text-sm" }, copy.workspace), h(WorkspaceSelect, {
              projectId: "~organization-workspace", workspace: draft.workspace ?? "", onChange: (value: string) => set("workspace", value),
              variant: "form", fieldLabel: copy.workspace, emptyLabel: copy.autoDirectory, disabled: busy,
            })),
          ],
          step === "review" && h("dl", { className: "divide-y divide-line-muted border-y border-line-muted" }, ...reviewRows.filter(([, value]) => value).map(([label, value]) => h("div", {
            key: label, className: "grid gap-1 py-3 text-sm", style: { gridTemplateColumns: "minmax(7rem, 1fr) minmax(0, 2fr)" },
          }, h("dt", { className: "text-fg-muted" }, label), h("dd", { className: "whitespace-pre-wrap break-words" }, value))))),
        h("footer", { className: "mt-6 flex items-center justify-end gap-2 border-t border-line-muted pt-4" },
          stepIndex > 0 && state.canEdit && h(Button, { type: "button", onClick: () => void request("back"), disabled: busy || changedElsewhere, className: "min-h-11" }, copy.back),
          h(Button, { type: "submit", variant: "primary", disabled: busy || changedElsewhere, className: "min-h-11" }, busy ? copy.saving : step === "review" ? copy.finish : copy.next)))));
}
