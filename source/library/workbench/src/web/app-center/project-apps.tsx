import { useEffect, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router";
import { Button, EmptyState, NoticeStrip } from "@prismshadow/penguin-ui";
import {
  projectAppBase as base,
  projectAppEnabled,
  matchesProjectApp,
  useProjectAppCatalog,
  notifyProjectAppChange,
  type ProjectApp as App,
  apiErrorText,
  S,
  useLocale,
  useDocumentTitle,
  useTheme,
  useProject,
} from "@prismshadow/penguin-web/internal";

const packages = "/api/project-app-packages";

export function PackageManager() {
  const copy = S.appCenter;
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [replacement, setReplacement] = useState<{
    blob: File;
    current: string;
    next: string;
  } | null>(null);
  const [error, setError] = useState("");
  const [apps, setApps] = useState<App[] | null>(null);
  const [revision, setRevision] = useState(0);
  const { locale } = useLocale();
  useEffect(() => {
    const controller = new AbortController();
    fetch(packages, { signal: controller.signal })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw Error(result.error?.message);
        setApps(result.apps);
      })
      .catch((cause) => {
        if (!controller.signal.aborted)
          setError(cause instanceof Error ? cause.message : apiErrorText(cause));
      });
    return () => controller.abort();
  }, [revision]);
  async function upload(blob: File, replace?: string) {
    setReplacement(null);
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const url = replace ? packages + "?replace=" + encodeURIComponent(replace) : packages;
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/zip" },
        body: blob,
      });
      const result = await response.json();
      if (response.status === 409 && result.error?.code === "confirm_update") {
        setReplacement({ blob, current: result.error.current, next: result.error.next });
        return;
      }
      if (!response.ok) throw Error(result.error?.message || copy.appUnavailable);
      setMessage(
        (result.unchanged ? copy.samePackage : copy.packageImported) +
          " · " +
          result.id +
          " " +
          result.version,
      );
      setRevision((n) => n + 1);
      notifyProjectAppChange();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : apiErrorText(cause));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="space-y-4">
      <div className="flex items-center gap-3">
        <Button size="sm" disabled={busy} onClick={() => file.current?.click()}>
          {copy.importPackage}
        </Button>
        <input
          type="file"
          accept=".zip"
          hidden
          ref={file}
          onChange={(event) => {
            const blob = event.target.files?.[0];
            event.target.value = "";
            if (blob) void upload(blob);
          }}
        />
      </div>
      <p className="text-xs text-fg-muted">{copy.packageCapabilities}</p>
      {apps === null && !error && <p role="status">{S.common.loading}</p>}
      {apps?.length === 0 && <p className="text-sm text-fg-muted">{copy.noPackages}</p>}
      {apps?.map((app) => (
        <div
          key={app.id}
          className="flex items-center justify-between gap-3 border-t border-line py-3 text-sm"
        >
          <span>
            <strong>{locale === "zh" ? app.titleZh : app.title}</strong>
            <span className="mt-1 block text-xs text-fg-muted">
              {copy.hosted} · v{app.version}
            </span>
          </span>
          <a className="underline" href={packages + "/" + app.id} download>
            {copy.exportPackage}
          </a>
        </div>
      ))}
      {replacement && (
        <NoticeStrip tone="attention">
          {copy.confirmAppUpdate} {replacement.blob.name} · {replacement.current} →{" "}
          {replacement.next}
          <Button size="sm" onClick={() => void upload(replacement.blob, replacement.current)}>
            {copy.updatePackage}
          </Button>
          <Button size="sm" onClick={() => setReplacement(null)}>
            {S.common.cancel}
          </Button>
        </NoticeStrip>
      )}
      {message && (
        <p className="text-sm" role="status">
          {message}
        </p>
      )}
      {error && <NoticeStrip tone="attention">{error}</NoticeStrip>}
    </section>
  );
}

function AppFrame({ app, projectId, recordId }: { app: App; projectId: string; recordId: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const connection = useRef<MessagePort | null>(null);
  const { locale } = useLocale();
  const { dark } = useTheme();
  const title = locale === "zh" ? app.titleZh : app.title;
  useDocumentTitle(title);
  useEffect(() => {
    connection.current?.postMessage({ type: "scimate.app.appearance", dark, locale });
  }, [dark, locale]);
  const appPath = base(projectId) + "/" + app.id;
  useEffect(
    () => () => {
      connection.current?.close();
    },
    [],
  );
  function connect() {
    if (connection.current) return; // A later frame navigation receives no application capability.
    const channel = new MessageChannel();
    connection.current = channel.port1;
    channel.port1.onmessage = async ({ data }) => {
      if (
        !data ||
        !Number.isSafeInteger(data.id) ||
        !["GET", "PUT", "POST", "DELETE", "PATCH"].includes(data.method) ||
        typeof data.path !== "string" ||
        !/^\/(?:[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*)?$/.test(data.path)
      )
        return;
      try {
        const response = await fetch(appPath + "/api" + data.path, {
          method: data.method,
          redirect: "error",
          ...(data.method === "GET"
            ? {}
            : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(data.body) }),
        });
        channel.port1.postMessage({
          id: data.id,
          status: response.status,
          data: await response.json(),
        });
      } catch {
        channel.port1.postMessage({
          id: data.id,
          status: 502,
          data: { error: { message: S.appCenter.appUnavailable } },
        });
      }
    };
    frame.current?.contentWindow?.postMessage(
      {
        type: "scimate.app.connect",
        projectId,
        recordId,
        locale,
        dark,
      },
      "*",
      [channel.port2],
    );
  }
  return (
    <iframe
      title={title}
      ref={frame}
      onLoad={connect}
      src={appPath + "/frame"}
      sandbox="allow-scripts allow-forms allow-popups"
      className="h-full w-full border-0"
    />
  );
}

function InstalledApp({ projectId, appId, recordId }: { projectId: string; appId: string; recordId: string }) {
  const { data, error } = useProjectAppCatalog();
  if (error) return <NoticeStrip tone="attention">{error}</NoticeStrip>;
  if (!data) return <EmptyState title={S.common.loading} />;
  const app = data.apps.find(
    (item) => matchesProjectApp(item, appId) && projectAppEnabled(item),
  );
  return app ? (
    <AppFrame key={app.version} app={app} projectId={projectId} recordId={recordId} />
  ) : (
    <EmptyState title={S.appCenter.appUnavailable} />
  );
}
export function ProjectAppPage() {
  const { projectId, appId } = useParams();
  const [params] = useSearchParams();
  const record = params.get("record") ?? "";
  const recordId = /^[a-zA-Z0-9_-]{1,100}$/.test(record) ? record : "";
  const { currentProject, projectsLoading } = useProject();
  if (projectsLoading) return <EmptyState title={S.common.loading} />;
  if (!projectId || !appId || currentProject?.projectId !== projectId)
    return <EmptyState title={S.appCenter.appUnavailable} />;
  return <InstalledApp key={JSON.stringify([projectId, appId, recordId])} projectId={projectId} appId={appId} recordId={recordId} />;
}
