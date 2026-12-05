import { useEffect, useState } from "react";
import { Button, Input, NoticeStrip, useFormDraft, useSaving } from "@prismshadow/penguin-ui";
import {
  S,
  apiErrorText,
  apiFetch,
  notifyProjectAppChange,
  projectAppSourcesPath as path,
  useLocale,
} from "@prismshadow/penguin-web/internal";
import { SETTINGS_SCOPE } from "./lib/unsaved/scopes";

interface AppSource {
  revision: number;
  catalog: string;
  defaultCatalog: string;
  registry: string;
  automaticRegistry: boolean;
  count: number;
  compatible: number;
  catalogError?: string;
}

const sourceFields = (source?: AppSource) => ({
  catalog: source?.catalog ?? "",
  registry: source?.automaticRegistry ? "" : source?.registry ?? "",
});

export function ProjectAppSources({ busy, setBusy }: {
  busy: string | null;
  setBusy: (id: string | null) => void;
}) {
  const copy = S.appSources;
  const { locale } = useLocale();
  const [source, setSource] = useState<AppSource>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const saving = busy === "scimate-app-sources";
  const form = useFormDraft(sourceFields(source), {
    scope: SETTINGS_SCOPE,
  });
  useSaving(saving, SETTINGS_SCOPE);
  useEffect(() => {
    let current = true;
    apiFetch<AppSource>(path, { server: null, query: { locale } })
      .then((next) => { if (current) setSource(next); })
      .catch((cause) => { if (current) setError(apiErrorText(cause)); });
    return () => { current = false; };
  }, [attempt, locale]);

  async function save(action: "save" | "refresh" | "defaults") {
    if (!source) return;
    const refresh = action === "refresh";
    setBusy("scimate-app-sources");
    setError("");
    try {
      const result = await apiFetch<AppSource>(refresh ? `${path}/refresh` : path, {
        server: null,
        query: { locale },
        method: refresh ? "POST" : "PUT",
        body: refresh ? { revision: source.revision } : {
          catalog: action === "defaults" ? source.defaultCatalog : form.draft.catalog.trim(),
          registry: action === "defaults" ? "" : form.draft.registry.trim(),
          revision: source.revision,
        },
      });
      setSource(result);
      form.adopt(sourceFields(result));
      notifyProjectAppChange();
    } catch (cause) {
      setError(apiErrorText(cause));
      // A concurrent save can advance the revision. Reload the baseline and retain this draft.
      setAttempt((n) => n + 1);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-labelledby="scimate-app-sources-title" className="space-y-4 border-t border-line pt-6">
      <div>
        <h3 id="scimate-app-sources-title" className="text-sm font-semibold">{copy.title}</h3>
        <p className="mt-1 text-xs text-fg-muted">{copy.description}</p>
      </div>
      {source ? (
        <form className="space-y-3" onSubmit={(event) => {
          event.preventDefault();
          if (form.dirty && busy === null) void save("save");
        }}>
          <Input label={copy.catalog} type="url" size="sm" autoComplete="off"
            value={form.draft.catalog} disabled={busy !== null}
            onChange={(event) => form.patch({ catalog: event.target.value })} />
          <Input label={copy.registry} type="url" size="sm" autoComplete="off" hint={copy.urlHint}
            placeholder={source.automaticRegistry ? source.registry : undefined}
            value={form.draft.registry} disabled={busy !== null}
            onChange={(event) => form.patch({ registry: event.target.value })} />
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" size="sm" disabled={!form.dirty || busy !== null}>{S.common.save}</Button>
            {form.dirty && (
              <Button type="button" size="sm" disabled={busy !== null} onClick={form.reset}>{S.common.reset}</Button>
            )}
            {!!source.catalog && (
              <Button type="button" size="sm" disabled={form.dirty || busy !== null} onClick={() => void save("refresh")}>
                {copy.refresh}
              </Button>
            )}
            {(source.catalog !== source.defaultCatalog || !source.automaticRegistry) && (
              <Button type="button" size="sm" disabled={form.dirty || busy !== null} onClick={() => void save("defaults")}>
                {copy.restoreDefaults}
              </Button>
            )}
          </div>
          <p className="text-xs text-fg-muted" role="status">
            {saving ? S.common.loading : source.catalog
              ? copy.catalogStatus(source.count, source.compatible) : copy.unconfigured}
          </p>
        </form>
      ) : !error && <p className="text-xs text-fg-muted" role="status">{S.common.loading}</p>}
      {!error && source?.catalogError && <NoticeStrip tone="attention">{source.catalogError}</NoticeStrip>}
      {error && (
        <NoticeStrip tone="attention">
          {error}
          {!source && <Button size="sm" onClick={() => {
            setError("");
            setAttempt((n) => n + 1);
          }}>{S.common.retry}</Button>}
        </NoticeStrip>
      )}
    </section>
  );
}
