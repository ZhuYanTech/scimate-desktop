import { ApiError } from "@prismshadow/penguin-web/internal";

export type SetupStep = "profile" | "mode" | "organization" | "review";
export type SetupState = { step: SetupStep | "complete"; profile: Record<string, string>; complete: boolean; destination?: string; canEdit: boolean };
const setupFields = {
  profile: ["displayName", "role", "goals"],
  mode: ["mode"],
  organization: ["orgName", "orgId", "mission", "workspace"],
  review: [],
} as const;

export type SetupAction = "next" | "back" | "draft" | "workspace" | "workspace-draft" | "finish";
type SetupUpdate = { action: SetupAction; step: SetupStep; fields: Record<string, string> };

async function setupRequest(payload?: SetupUpdate): Promise<SetupState> {
  const response = await fetch("/api/onboarding", {
    credentials: "same-origin",
    ...(payload ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) } : {}),
  });
  const data = await response.json();
  if (!response.ok) throw new ApiError(response.status, data.error?.code ?? "setup_failed", data.error?.message ?? `HTTP ${response.status}`);
  return data;
}

export function readSetup() {
  return setupRequest();
}

export function saveSetup(step: SetupStep, action: SetupAction, draft: Record<string, string>) {
  const keys = action === "workspace" || action === "workspace-draft"
    ? [...setupFields.profile, ...setupFields.mode]
    : setupFields[step];
  const fields = Object.fromEntries(keys.map(key => [key, draft[key] ?? ""]));
  return setupRequest({ step, action, fields });
}
