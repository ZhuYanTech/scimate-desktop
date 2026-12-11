import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";
import { Link } from "react-router";
import { Button, EmptyState } from "@prismshadow/penguin-ui";
import definitions from "../../../../library/workbench/src/shipped-apps.json";
import { S } from "./strings";
import { useAuth } from "../state/auth";
import { isAppCenterRoute, isLegacyPluginRoute } from "./app-center-path";
import type { DistributionSource } from "./distribution-source";

export const systemEntry = (key: string) => definitions.find((entry) => entry.key === key);
export function routeSystemApp(path: string, search: string) {
  const query = new URLSearchParams(search);
  // The host owns the recovery entry even while the plugin manager is stopped.
  if (isLegacyPluginRoute(path) || (isAppCenterRoute(path) && query.get("app") === "system_agent/plugins")) return;
  if (path === "/org/settings" && query.get("section") === "models") return "models";
  // Session-owned tools continue to work even when their project directory is closed.
  if (path.startsWith("/session-tools/") && query.has("session")) return;
  if (path.startsWith("/app/") && query.get("machine")) return;
  const key =
    path.match(/^\/app\/[^/]+\/([^/]+\/[^/]+)/)?.[1] ??
    (["/apps", "/org/apps", "/project-assets/apps"].includes(path) ? query.get("app") : null);
  return definitions.find(
    (entry) =>
      entry.key === key ||
      (entry.path && (entry.path === path || path.startsWith(entry.path + "/"))),
  )?.id;
}
export type SystemRelease = { version: string; integrity: string; package: string } & DistributionSource;
export type SystemPackage = {
  id: string;
  kind: "page" | "workbench" | "adapter";
  title?: string;
  titleZh?: string;
  installed: boolean;
  enabled: boolean;
  version: string | null;
  candidates?: SystemRelease[];
} & DistributionSource;

export const systemAppUpdateCount = (apps: readonly SystemPackage[]) =>
  apps.filter((app) => app.installed && app.candidates?.length).length;

type Availability = {
  disabled: string[] | null;
  apps: SystemPackage[];
  catalogError: boolean;
};
type Policy = Availability & { error: string; refresh: () => Promise<void> };
const unreadable: Availability = { disabled: null, apps: [], catalogError: false };
const Context = createContext<Policy>({
  ...unreadable, disabled: [], error: "", refresh: async () => {},
});
export const useSystemPolicy = () => useContext(Context);

export function SystemPolicyProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [status, setStatus] = useState(unreadable);
  const [error, setError] = useState("");
  const sequence = useRef(0);
  const refresh = useCallback(async () => {
    const revision = ++sequence.current;
    if (!user) {
      setStatus(unreadable);
      return;
    }
    try {
      const response = await fetch("/api/system-apps");
      if (!response.ok) throw Error(String(response.status));
      const data = await response.json();
      if (revision === sequence.current) {
        setStatus({
          disabled: data.disabled,
          apps: Array.isArray(data.apps) ? data.apps : [],
          catalogError: Boolean(data.catalogError),
        });
        setError("");
      }
    } catch {
      if (revision === sequence.current) {
        setStatus(unreadable);
        setError(S.appCenter.policyError);
      }
    }
  }, [user?.userId]);
  useEffect(() => {
    void refresh();
    const visible = () => {
      if (!document.hidden) void refresh();
    };
    const sync = (event: StorageEvent) => {
      if (event.key === "scimate.system-apps") visible();
    };
    window.addEventListener("storage", sync);
    window.addEventListener("focus", visible);
    document.addEventListener("visibilitychange", visible);
    const timer = window.setInterval(visible, 15000);
    return () => {
      sequence.current++;
      window.clearInterval(timer);
      window.removeEventListener("storage", sync);
      window.removeEventListener("focus", visible);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [refresh]);
  return <Context.Provider value={{ ...status, error, refresh }}>{children}</Context.Provider>;
}

export function SystemAppPage({ id, children }: { id: string | undefined; children: ReactNode }) {
  const { apps } = useSystemPolicy();
  const app = apps.find((item) => item.id === id);
  return app?.kind === "page" && app.version && app.enabled
    ? <InstalledSystemPage key={`${app.id}/${app.version}`} id={app.id} version={app.version} />
    : <>{children}</>;
}

function InstalledSystemPage({ id, version }: { id: string; version: string }) {
  const [loaded, setLoaded] = useState<{ Page?: ComponentType; failed?: true }>({});
  useEffect(() => {
    let current = true;
    const path = `/api/system-apps/${encodeURIComponent(id)}/module/${encodeURIComponent(version)}`;
    void import(/* @vite-ignore */ path).then(({ default: Page }) => {
      if (typeof Page !== "function") throw Error("Missing system application page.");
      if (current) setLoaded({ Page });
    }).catch(() => { if (current) setLoaded({ failed: true }); });
    return () => { current = false; };
  }, [id, version]);
  return loaded.Page ? <loaded.Page /> : <EmptyState title={loaded.failed ? S.appCenter.entryUnavailable : S.common.loading} />;
}

export function SystemGate({ id, children }: { id: string | undefined; children: ReactNode }) {
  const { disabled, error, refresh } = useSystemPolicy();
  const { user } = useAuth();
  if (!id) return <>{children}</>;
  if (!disabled)
    return (
      <EmptyState
        title={error || S.common.loading}
        action={error && <Button onClick={() => void refresh()}>{S.common.retry}</Button>}
      />
    );
  if (disabled.includes(id) || (id === "machines" && !user?.isAdmin))
    return (
      <EmptyState
        title={S.appCenter.entryUnavailable}
        action={
          <Link className="underline" to="/apps">
            {S.appCenter.title}
          </Link>
        }
      />
    );
  return <>{children}</>;
}
