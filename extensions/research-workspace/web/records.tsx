import { Button } from "@prismshadow/penguin-ui";
import { statuses, type Copy, type Item, type Status } from "./model";

export function dateLabel(value: string, locale: string, withTime = false) {
  return new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "short",
    day: "numeric",
    ...(withTime ? ({ hour: "2-digit", minute: "2-digit" } as const) : {}),
  }).format(new Date(value.length === 10 ? value + "T12:00:00" : value));
}

export function RecordRow({
  item,
  t,
  locale,
  stage,
  edit,
  setStatus,
  busy,
}: {
  item: Item;
  t: Copy;
  locale: string;
  stage?: string;
  edit: () => void;
  setStatus: (item: Item, status: Status) => void;
  busy: boolean;
}) {
  const localToday = new Date();
  localToday.setHours(0, 0, 0, 0);
  const dueTime = item.due ? new Date(item.due + "T00:00:00").valueOf() : NaN;
  const alert =
    item.status !== "done" &&
    Number.isFinite(dueTime) &&
    dueTime <= +localToday;
  return (
    <article className="rw-record">
      <div className="rw-record-head">
        <button
          className="rw-record-title"
          onClick={edit}
          title={t.edit[item.type]}
        >
          {item.title}
        </button>
        {item.type !== "output" && (
          <div className={"rw-status rw-status-" + item.status}>
            <span aria-hidden="true" className="rw-dot" />
            <select
              aria-label={t.changeStatus + " · " + item.title}
              value={item.status}
              aria-disabled={busy || undefined}
              onPointerDown={(e) => {
                if (busy) e.preventDefault();
              }}
              onKeyDown={(e) => {
                if (busy && e.key !== "Tab" && e.key !== "Escape")
                  e.preventDefault();
              }}
              onChange={(e) => setStatus(item, e.target.value as Status)}
            >
              {statuses.map((s) => (
                <option key={s} value={s}>
                  {t.status[s]}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
      {item.description && <p className="rw-description">{item.description}</p>}
      <div className="rw-meta">
        {stage && <span>{stage}</span>}
        {item.type === "task" && (
          <span>
            {t.assignee} · {item.assignee || t.unassigned}
          </span>
        )}
        {item.type !== "output" &&
          (item.due ? (
            <time className={alert ? "rw-due-alert" : ""} dateTime={item.due}>
              {alert ? (dueTime === +localToday ? t.today : t.overdue) : t.due}{" "}
              · {dateLabel(item.due, locale)}
            </time>
          ) : (
            <span>{t.unscheduled}</span>
          ))}
        {item.type === "output" && (
          <time dateTime={item.updatedAt}>
            {t.updated} · {dateLabel(item.updatedAt, locale)}
          </time>
        )}
        {item.link && (
          <a
            href={item.link}
            target="_blank"
            rel="noreferrer"
            className="rw-link"
          >
            {t.reference}
          </a>
        )}
      </div>
    </article>
  );
}

export function SectionHeading({
  title,
  action,
  onClick,
}: {
  title: string;
  action?: string;
  onClick?: () => void;
}) {
  return (
    <div className="rw-section-head">
      <h2>{title}</h2>
      {action && (
        <Button variant="ghost" size="xs" onClick={onClick}>
          {action}
        </Button>
      )}
    </div>
  );
}
