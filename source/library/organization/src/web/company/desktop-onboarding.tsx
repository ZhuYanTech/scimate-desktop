import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button, GlyphIcon, ICONS, Input, ModalPortalHost, Textarea } from "@prismshadow/penguin-ui";
import {
  ApiError,
  flushAccountSync,
  getPrefs,
  apiErrorText,
  useThemePackList,
  BRAND_LOGO_URL,
  brand,
  S,
  useLocale,
  useTheme,
  themeEntries,
  themeName,
} from "@prismshadow/penguin-web/internal";
import { WorkspaceSelect } from "@prismshadow/penguin-library-workspace/web/workspace-select";
import { readSetup, saveSetup, type SetupAction, type SetupState } from "./onboarding-api";
import "./desktop-onboarding.css";

function StylePreview() {
  const t = S.desktopSetup;
  return <div className="setup-preview" role="img" aria-label={t.preview}>
    <div className="setup-preview-nav">
      <strong><GlyphIcon d={ICONS.folder} size={16}/>{t.project}</strong>
      <span><GlyphIcon d={ICONS.plus} size={15}/>{t.newChat}</span>
    </div>
    <div className="setup-preview-main">
      <h3>{t.newChat}</h3>
      <div className="setup-preview-composer ui-glass" data-slot="composer">
        {t.ask}<b><GlyphIcon d={ICONS.arrowUp} size={14}/></b>
      </div>
    </div>
  </div>;
}

function SetupDialog({ children, step }: {children: ReactNode; step: string}) {
  const [panel, setPanel] = useState<HTMLDialogElement | null>(null);
  useLayoutEffect(() => {
    if (!panel) return;
    panel.showModal();
    return () => panel.close();
  }, [panel]);
  useLayoutEffect(() => {
    panel?.querySelector<HTMLElement>("h1")?.focus();
    panel?.querySelector(".setup-body")?.scrollTo(0, 0);
  }, [panel, step]);
  return <dialog ref={setPanel} className="setup-dialog" aria-modal="true" aria-labelledby="setup-title"
    onCancel={e => e.preventDefault()} onKeyDown={e => {
      // Leave native text editing and tab traversal intact, keep workbench shortcuts behind the dialog.
      if (e.metaKey || e.ctrlKey || e.altKey) e.stopPropagation();
    }}>
    <ModalPortalHost.Provider value={panel}>{children}</ModalPortalHost.Provider>
  </dialog>;
}

export function DesktopOnboarding({children}: {children: ReactNode}) {
  const t = S.desktopSetup;
  const {locale, setLang} = useLocale();
  const {themeId, setThemeId, appliedTheme, themePackFailed, retryThemePack} = useTheme();
  const themes = themeEntries(useThemePackList().value ?? []).filter(entry => entry.loadable);
  const [state, setState] = useState<SetupState>();
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [finishedHere, setFinishedHere] = useState(false);
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);

  function adopt(next: SetupState) {
    setState(next);
    setDraft({ ...next.profile, mode: next.profile.mode || "personal" });
  }
  useEffect(() => {
    let active = true;
    readSetup().then(next => { if (active) adopt(next); }, reason => { if (active) setError(reason); });
    return () => { active = false; };
  }, []);

  const page = finishedHere ? "ready" : !state ? "loading" : state.step === "review" ? "style"
    : state.step === "organization" ? "organization" : "welcome";
  const path = draft.mode === "organization" ? ["welcome", "organization", "style"] : ["welcome", "style"];
  const label = {welcome:t.workspace, organization:t.organization, style:t.style};
  const input = (key: string) => ({
    value: draft[key] ?? "", disabled: busy,
    onChange: (event: { target: {value: string} }) => setDraft(old => ({...old, [key]:event.target.value})),
  });
  const conflict = error instanceof ApiError && error.code === "setup_step_changed";
  async function move(direction: "next" | "back" | "reload" | "language") {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError(undefined);
    let finishing = false;
    try {
      if (direction === "reload" || !state) {
        adopt(await readSetup());
        return;
      }
      if (state.step === "complete") return;
      const language = direction === "language";
      if (language && !state.canEdit) {
        setLang(locale === "zh" ? "en" : "zh");
        return;
      }

      let action: SetupAction = language ? "draft" : direction;
      if (state.step === "profile" || state.step === "mode") {
        action = language ? "workspace-draft" : "workspace";
      } else if (state.step === "review") {
        // The default can be visible without an account preference. Persist it on the
        // same path as an explicit selection and verify before advancing the wizard.
        setThemeId(themeId);
        await flushAccountSync();
        if ((await getPrefs()).prefs.themeId !== themeId) {
          setError(t.themeError);
          return;
        }
        if (direction === "next") action = "finish";
      }
      finishing = action === "finish";
      const next = await saveSetup(state.step, action, draft);
      if (next.complete) setFinishedHere(true);
      adopt(next);
      if (language && !next.complete) setLang(locale === "zh" ? "en" : "zh");
    } catch (reason) {
      setError(reason);
      if (finishing) {
        // A dropped finish response can follow a committed write. An organization
        // created before a later write failed must also remain locked on retry.
        const current = await readSetup().catch(() => undefined);
        if (current?.complete) { setFinishedHere(true); setError(undefined); }
        if (current) adopt(current);
      }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  if (state?.complete && !finishedHere) return children;
  if (!state && !error) return <div role="status" className="sr-only">{t.load}</div>;
  const pendingTheme = page === "style" && appliedTheme.id !== themeId;
  return <>
    <div inert aria-hidden="true">{children}</div>
    <SetupDialog step={page}>
      <form className="setup-form" aria-busy={busy} onSubmit={e => {
        e.preventDefault();
        if (page === "ready") window.location.replace(state?.destination === "/org" ? "/org" : "/chat");
        else void move(conflict || page === "loading" ? "reload" : "next");
      }}>
        <header className="setup-brand">
          <span><img src={BRAND_LOGO_URL} width="34" height="34" alt=""/>{brand.name}</span>
          {state && page !== "ready" && <button type="button" className="setup-language" disabled={busy}
            onClick={() => void move("language")}>{t.lang}</button>}
        </header>
        <div className="setup-body">
          {page === "ready" && <svg className="setup-check" viewBox="0 0 48 48" aria-hidden="true">
            <circle cx="24" cy="24" r="20"/><path d="m14 24 7 7 13-15" pathLength="1"/>
          </svg>}
          <h1 id="setup-title" tabIndex={-1}>{page === "loading" ? t.workspace : t[page]}</h1>
          {page !== "loading" && <p className="setup-help">{page === "ready" ? t.readyHelp : page === "welcome" ? t.intro : page === "organization" ? t.orgHelp : t.styleHelp}</p>}
          {page === "welcome" && <div className="setup-fields">
            <Input label={t.name} required maxLength={32} autoComplete="nickname" {...input("displayName")}/>
            <fieldset disabled={busy}><legend>{t.workspace}</legend><div className="setup-modes">
              {(["personal", "organization"] as const).map(mode => <label key={mode} className="setup-mode">
                <input type="radio" name="mode" value={mode} checked={draft.mode === mode}
                  onChange={() => setDraft(old => ({...old, mode}))}/>
                <GlyphIcon d={mode === "personal" ? ICONS.user : ICONS.building} size={21}/>
                <span><strong>{mode === "personal" ? t.personal : t.team}</strong>
                  <small>{mode === "personal" ? t.personalHelp : t.teamHelp}</small></span>
              </label>)}
            </div></fieldset>
            <details><summary>{t.optional}</summary><div className="setup-fields">
              <Input label={t.role} maxLength={100} {...input("role")}/>
              <Textarea label={t.goals} maxLength={1000} rows={2} {...input("goals")}/>
            </div></details>
          </div>}
          {page === "organization" && <div className="setup-fields">
            <Input label={t.orgName} required maxLength={100} {...input("orgName")}/>
            <Input label={t.orgId} required pattern="[a-z][a-z0-9_]{1,63}" maxLength={64} hint={t.orgIdHelp} {...input("orgId")}/>
            <Textarea label={t.mission} required rows={2} maxLength={1000} {...input("mission")}/>
            <div><p>{t.directory}</p><WorkspaceSelect projectId="~organization-workspace" variant="form"
              fieldLabel={t.directory} emptyLabel={t.auto} workspace={draft.workspace ?? ""} disabled={busy}
              onChange={workspace => setDraft(old => ({...old, workspace}))}/></div>
          </div>}
          {page === "style" && <div className="setup-fields">
            <StylePreview/>
            <fieldset className="setup-styles" aria-label={t.style} disabled={busy}>
              {themes.map(entry => <label key={entry.id}><input type="radio" name="theme" checked={entry.id === themeId}
                value={entry.id} onChange={() => setThemeId(entry.id)}/>{themeName(entry,locale)}</label>)}
            </fieldset>
            {themePackFailed && <button type="button" onClick={retryThemePack}>{t.retry}</button>}
          </div>}
          {error !== undefined && <p className="setup-error" role="alert">{typeof error === "string" ? error : apiErrorText(error)}</p>}
        </div>
        <footer className="setup-footer">
          {page !== "ready" && page !== "loading" && <ol className="setup-progress" aria-label={t.workspace}>
            {path.map((key, index) => <li key={key} aria-current={key === page ? "step" : undefined}
              data-done={index < path.indexOf(page)}><span>{index + 1}. {label[key as keyof typeof label]}</span></li>)}
          </ol>}
          <div className="setup-actions">
            {(page === "organization" || page === "style") && state?.canEdit &&
              <Button type="button" disabled={busy || conflict || pendingTheme} onClick={() => void move("back")}>{t.back}</Button>}
            <Button type="submit" variant="primary" formNoValidate={conflict} disabled={busy || (!conflict && pendingTheme)}>
              {busy ? t.saving : conflict || !state ? t.retry : page === "ready" ? t.enter : page === "style" ? t.finish : t.next}
            </Button>
          </div>
        </footer>
      </form>
    </SetupDialog>
  </>;
}
