import definitions from "./shipped-apps.json" with { type: "json" };

export const shippedApps = definitions;
export function shippedWorkbench(agent: string, id: string) {
  const key = agent + "/" + id.toLowerCase();
  return definitions.some((app) => app.key === key);
}
