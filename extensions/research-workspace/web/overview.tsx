import { Button } from "@prismshadow/penguin-ui";
import { useState } from "react";
import { dateLabel, RecordRow, SectionHeading } from "./records";
import {
  stageName,
  type Board,
  type Copy,
  type Editor,
  type Item,
  type Kind,
  type Status,
} from "./model";

interface Props {
  board: Board;
  t: Copy;
  locale: string;
  sorted: Item[];
  busy: boolean;
  edit: (editor: Editor) => void;
  browse: (kind: Kind, stage?: string) => void;
  setStatus: (item: Item, status: Status) => void;
}
export function Overview({
  board,
  t,
  locale,
  sorted,
  busy,
  edit,
  browse,
  setStatus,
}: Props) {
  const [expanded, setExpanded] = useState(false);
  const longBrief =
    (board.brief?.plan.length ?? 0) > 180 ||
    (board.brief?.question.length ?? 0) > 120 ||
    (board.brief?.plan.split("\n").length ?? 0) > 3;
  const [allHistory, setAllHistory] = useState(false);
  const names = new Map(board.stages.map((s) => [s.id, stageName(s, t)]));
  const active = board.stages.findIndex((s) => s.id === board.currentStage);
  const recent = [...board.history].reverse();
  const slots = (["task", "milestone"] as const).map((kind) => {
    const candidates = sorted.filter(
      (i) =>
        i.stage === board.currentStage &&
        i.type === kind &&
        i.status !== "done",
    );
    const item = candidates[0];
    return (
      <section key={kind} className="rw-slot">
        <SectionHeading
          title={kind === "task" ? t.nextTask : t.nextMilestone}
          action={t.allRecords}
          onClick={() => browse(kind, board.currentStage)}
        />
        {item ? (
          <RecordRow
            {...{ item, t, locale, busy, setStatus }}
            edit={() => edit({ mode: "item", kind, item })}
          />
        ) : (
          <div className="rw-empty-slot">
            <p>{kind === "task" ? t.noNextTask : t.noNextMilestone}</p>
            <Button size="sm" onClick={() => edit({ mode: "item", kind })}>
              {t.add[kind]}
            </Button>
          </div>
        )}
      </section>
    );
  });
  return (
    <>
      <section
        className={
          "rw-brief" + (longBrief && !expanded ? " rw-brief-compact" : "")
        }
        aria-label={t.brief}
      >
        <h1 className="rw-question">
          {board.brief?.question || t.blankQuestion}
        </h1>
        {board.brief?.plan ? (
          <p className="rw-plan">{board.brief.plan}</p>
        ) : (
          !board.brief && <p className="rw-plan">{t.blankPlan}</p>
        )}
        {longBrief && (
          <Button
            size="sm"
            variant="ghost"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? t.collapseBrief : t.openPlan}
          </Button>
        )}
        <Button
          size="sm"
          variant={board.brief ? "ghost" : "primary"}
          onClick={() => edit({ mode: "editBrief" })}
        >
          {board.brief ? t.editBrief : t.startQuestion}
        </Button>
      </section>
      <section className="rw-route" aria-label={t.trajectory}>
        <div className="rw-route-top">
          <div className="rw-current">
            <span className="rw-stage-index" aria-hidden="true">
              {String(active + 1).padStart(2, "0")}
              <small> / {String(board.stages.length).padStart(2, "0")}</small>
            </span>
            <div>
              <div className="rw-caption">{t.activeStage}</div>
              <h2>{names.get(board.currentStage)}</h2>
            </div>
          </div>
          <div className="rw-route-actions">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => edit({ mode: "addStage" })}
            >
              {t.addStage}
            </Button>
            <Button size="sm" onClick={() => edit({ mode: "advance" })}>
              {t.advance}
            </Button>
          </div>
        </div>
        <ol className="rw-rail">
          {board.stages.map((s, i) => (
            <li key={s.id} aria-current={i === active ? "step" : undefined}>
              <span className="rw-rail-line" aria-hidden="true" />
              <span>{stageName(s, t)}</span>
            </li>
          ))}
        </ol>
      </section>
      <div className="rw-delivery">{slots}</div>
      <section className="rw-history">
        <SectionHeading
          title={t.history}
          action={
            recent.length > 1
              ? allHistory
                ? t.lessHistory
                : t.allHistory
              : undefined
          }
          onClick={() => setAllHistory(!allHistory)}
        />
        {recent.length ? (
          <ol>
            {(allHistory ? recent : recent.slice(0, 1)).map((event, i) => (
              <li key={i} className="rw-event">
                <time dateTime={event.at}>
                  {dateLabel(event.at, locale, true)}
                </time>
                <div>
                  <strong>
                    {names.get(event.from)} → {names.get(event.to)}
                  </strong>
                  <p>{event.note}</p>
                  <small>{event.userId}</small>
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <p className="rw-empty-slot">{t.noHistory}</p>
        )}
      </section>
    </>
  );
}
