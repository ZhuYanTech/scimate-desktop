import { useEffect, useRef, useState } from "react";
import { Button, NoticeStrip, SettingsList, ToggleRow } from "@prismshadow/penguin-ui";
import {
  getAgentProjectApps,
  S,
  setAgentProjectAppAuthorization,
  toastApiError,
  useLocale,
} from "@prismshadow/penguin-web/internal";
import type { AgentProjectAppsResponse } from "@prismshadow/penguin-server/api";

export function ProjectAppAuthorizations({ projectId, agentId }: { projectId: string; agentId: string }) {
  const { locale } = useLocale();
  const copy = S.projectAppAuthorization;
  const [data, setData] = useState<AgentProjectAppsResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const locked = useRef(false);
  useEffect(() => {
    let current = true;
    getAgentProjectApps(projectId, agentId).then((result) => {
      if (current) setData(result);
    }).catch(() => {
      if (current) setFailed(true);
    });
    return () => { current = false; };
  }, [projectId, agentId, attempt]);

  const change = async (id: string, authorized: boolean) => {
    if (locked.current) return;
    locked.current = true;
    setSaving(true);
    try {
      const saved = await setAgentProjectAppAuthorization(projectId, agentId, id, authorized);
      setData((current) => current && {
        ...current,
        apps: current.apps.map((app) => app.id === id ? { ...app, authorized: saved.authorized } : app),
      });
    } catch (error) {
      toastApiError(error, { text: copy.saveError });
    } finally {
      locked.current = false;
      setSaving(false);
    }
  };

  return (
    <section aria-label={copy.heading} className="space-y-2">
      <h2 className="text-sm font-semibold">{copy.heading}</h2>
      <p className="text-sm text-fg-muted">{copy.description}</p>
      {failed ? (
        <NoticeStrip tone="danger">
          {copy.unavailable}
          <Button size="sm" onClick={() => { setFailed(false); setAttempt((n) => n + 1); }}>{S.common.retry}</Button>
        </NoticeStrip>
      ) : (
        <SettingsList label={copy.heading} loading={!data} skeletonRows={1} empty={copy.notInstalled}>
          {data?.apps.map((app) => (
            <li key={app.id} className="border-b border-line last:border-b-0">
              <ToggleRow
                label={locale === "zh" ? app.titleZh : app.title}
                hint={!app.enabled ? copy.disabled : !app.hasTools ? copy.noTools
                  : app.authorized ? copy.authorized : copy.required}
                checked={app.authorized}
                disabled={!data.canManage || saving || (!app.authorized && (!app.enabled || !app.hasTools))}
                onChange={(checked) => void change(app.id, checked)}
              />
            </li>
          ))}
        </SettingsList>
      )}
    </section>
  );
}
