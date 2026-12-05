import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Button, Select, Tabs } from "@prismshadow/penguin-ui";
import type { Connection } from "./entry";
import { RecordDialog, type Draft } from "./editor";
import { Overview } from "./overview";
import { RecordRow } from "./records";
import icon from "../market/icon.png";
import {
  copy,
  kinds,
  stageName,
  statuses,
  type Board,
  type Editor,
  type Item,
  type Kind,
  type Status,
} from "./model";

type View = "overview" | Kind;
export default function ResearchPage({
  projectId,
  request,
  locale,
}: Connection) {
  const t = copy[locale];
  const [board, setBoard] = useState<Board | null>(null);
  const [failed, setFailed] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [view, setView] = useState<View>("overview");
  const [stage, setStage] = useState("");
  const [status, setStatus] = useState("");
  const [editor, setEditor] = useState<Editor | null>(null);
  const drafts = useRef(new Map<string, Draft>());
  const draftKey =
    editor?.mode === "item"
      ? [editor.kind, editor.item?.id || stage || board?.currentStage].join("/")
      : editor?.mode || "";
  const opener = useRef<HTMLElement | null>(null);
  const statusPending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [rowError, setRowError] = useState("");
  const [stale, setStale] = useState(false);
  const [savedTick, setSavedTick] = useState(0);
  const unavailable = useRef(t.unavailable);
  unavailable.current = t.unavailable;

  const applyBoard = useCallback((next: Board) => {
    const focused = document.activeElement;
    if (
      !(focused instanceof HTMLSelectElement) ||
      !focused.closest(".rw-status") ||
      !document.hasFocus()
    ) {
      setBoard(next);
      return;
    }
    // A new status can reorder a keyed row or remove it from the current filter.
    // Take the focus snapshot immediately before committing, after the HTTP wait.
    flushSync(() => setBoard(next));
    if (document.activeElement === document.body) {
      const target = focused.isConnected
        ? focused
        : document.querySelector<HTMLElement>(
            ".rw-record-title, .rw-empty-slot button, .rw-list-head button",
          );
      target?.focus({ preventScroll: true });
    }
  }, []);

  useEffect(() => {
    let live = true;
    request("/")
      .then(({ status, data }) => {
        if (status >= 400)
          throw new Error(data.error?.message || unavailable.current);
        if (live) {
          applyBoard(data);
          setFailed("");
        }
      })
      .catch((e) => {
        if (live) {
          setFailed(e.message || unavailable.current);
          setBoard(null);
        }
      });
    return () => {
      live = false;
    };
  }, [refresh, request, applyBoard]);
  useEffect(() => {
    const timer = setTimeout(() => setNotice(""), 3200);
    return () => clearTimeout(timer);
  }, [savedTick]);

  function browse(next: View, focus = "") {
    setView(next);
    setStage(focus);
    setStatus("");
    setRowError("");
  }
  function edit(target: Editor) {
    opener.current = document.activeElement as HTMLElement;
    setStale(false);
    setEditor(target);
    setRowError("");
  }
  const close = useCallback(() => {
    setEditor(null);
    requestAnimationFrame(() => opener.current?.focus());
  }, []);
  async function save(path: string, payload: object, method: string) {
    const response = await request(path, method, {
      ...payload,
      revision: board!.revision,
    });
    const { data } = response;
    if (response.status >= 400) {
      if (response.status === 409) {
        setStale(true);
        setRefresh((n) => n + 1);
        throw new Error(
          statusPending.current && !editor ? t.statusConflict : t.conflict,
        );
      }
      if (
        [401, 403, 404].includes(response.status) &&
        data.error?.code !== "missing_item"
      ) {
        drafts.current.clear();
        setEditor(null);
        setBoard(null);
        setFailed(data.error?.message || t.unavailable);
      }
      throw new Error(data.error?.message || t.failed);
    }
    applyBoard(data);
    setNotice(t.saved);
    setSavedTick((n) => n + 1);
  }
  async function updateStatus(item: Item, status: Status) {
    if (statusPending.current || item.status === status) return;
    statusPending.current = true;
    setBusy(true);
    setRowError("");
    try {
      await save("/items/" + item.id, { ...item, status }, "PUT");
    } catch (error) {
      setRowError(error instanceof Error ? error.message : t.failed);
    } finally {
      statusPending.current = false;
      setBusy(false);
    }
  }
  if (!board)
    return (
      <main className="rw-load" role="status">
        {failed || t.loading}
        {failed && (
          <Button
            size="sm"
            onClick={() => {
              setFailed("");
              setRefresh((n) => n + 1);
            }}
          >
            {t.retry}
          </Button>
        )}
      </main>
    );

  const names = new Map(board.stages.map((s) => [s.id, stageName(s, t)]));
  const sorted = [...board.items].sort(
    (a, b) =>
      Number(b.stage === board.currentStage) -
        Number(a.stage === board.currentStage) ||
      (a.due || "9999").localeCompare(b.due || "9999") ||
      Number(b.status === "active") - Number(a.status === "active") ||
      b.updatedAt.localeCompare(a.updatedAt),
  );
  const all = sorted.filter((item) => item.type === view);
  const items = all.filter(
    (item) =>
      (!stage || item.stage === stage) &&
      (view === "output" ||
        !status ||
        (status === "unfinished"
          ? item.status !== "done"
          : item.status === status)),
  );
  const views = [
    { key: "overview" as const, label: t.overview },
    ...kinds.map((k) => ({ key: k, label: t.kind[k] })),
  ];
  return (
    <main className="rw-page">
      <div className="rw-shell">
        <header className="rw-brand">
          <img src={icon} width="36" height="36" alt="" />
          <strong>{t.name}</strong>
          <span className="rw-divider" aria-hidden="true" />
          <span title={projectId}>{board.projectName}</span>
        </header>
        <nav
          aria-label={t.sectionNav}
          className="rw-nav"
          onKeyDown={(e) => {
            if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(e.key))
              return;
            const tabs = Array.from(
              e.currentTarget.querySelectorAll<HTMLButtonElement>(
                '[role="tab"]',
              ),
            );
            const index = tabs.indexOf(
              document.activeElement as HTMLButtonElement,
            );
            if (index < 0) return;
            e.preventDefault();
            const next =
              e.key === "Home"
                ? 0
                : e.key === "End"
                  ? tabs.length - 1
                  : (index + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) %
                    tabs.length;
            tabs[next]!.focus();
            tabs[next]!.click();
          }}
        >
          <Tabs items={views} active={view} onChange={(v) => browse(v)} />
        </nav>
        {rowError && (
          <p className="rw-error" role="alert">
            {rowError}
          </p>
        )}
        {view === "overview" ? (
          <Overview
            {...{ board, t, locale, sorted, busy, edit, browse }}
            setStatus={updateStatus}
          />
        ) : (
          <section className="rw-list">
            <div className="rw-list-head">
              <h1>{t.kind[view]}</h1>
              <Button
                size="sm"
                variant="primary"
                onClick={() => edit({ mode: "item", kind: view })}
              >
                {t.add[view]}
              </Button>
            </div>
            <div className="rw-filters">
              <Select
                aria-label={t.stage}
                value={stage}
                onChange={(e) => setStage(e.target.value)}
              >
                <option value="">{t.allStages}</option>
                {board.stages.map((s) => (
                  <option key={s.id} value={s.id}>
                    {names.get(s.id)}
                  </option>
                ))}
              </Select>
              {view !== "output" && (
                <Select
                  aria-label={t.state}
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                >
                  <option value="">{t.allStates}</option>
                  <option value="unfinished">{t.unfinished}</option>
                  {statuses.map((s) => (
                    <option key={s} value={s}>
                      {t.status[s]}
                    </option>
                  ))}
                </Select>
              )}
              {(stage || status) && (
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => {
                    setStage("");
                    setStatus("");
                  }}
                >
                  {t.clearFilter}
                </Button>
              )}
              <span className="rw-count">
                {items.length} {t.recordCount}
              </span>
            </div>
            {items.length ? (
              <ul>
                {items.map((item) => (
                  <li key={item.id}>
                    <RecordRow
                      {...{ item, t, locale, busy }}
                      stage={names.get(item.stage)}
                      edit={() => edit({ mode: "item", kind: view, item })}
                      setStatus={updateStatus}
                    />
                  </li>
                ))}
              </ul>
            ) : (
              <div className="rw-empty">
                <h2>{all.length ? t.noMatch : t.none[view]}</h2>
                <p>
                  {!all.length &&
                    {
                      task: t.emptyTask,
                      milestone: t.emptyMilestone,
                      output: t.emptyOutput,
                    }[view]}
                </p>
              </div>
            )}
          </section>
        )}
      </div>
      {notice && (
        <div className="rw-notice" role="status">
          {notice}
        </div>
      )}
      {editor && (
        <RecordDialog
          editor={editor}
          board={board}
          initialStage={stage || board.currentStage}
          t={t}
          draft={drafts.current.get(draftKey)}
          dismiss={(draft) => {
            drafts.current.set(draftKey, draft);
            close();
          }}
          close={() => {
            drafts.current.delete(draftKey);
            close();
          }}
          save={async (path, payload, method) => {
            await save(path, payload, method);
            if (editor.mode === "item" && view !== "overview") {
              const fields = payload as Item;
              if (stage && stage !== fields.stage) setStage(fields.stage);
              if (
                status &&
                !(status === "unfinished" && fields.status !== "done")
              )
                setStatus("");
            }
          }}
          conflict={stale}
        />
      )}
    </main>
  );
}
