import { useState } from "react";
import {
  Button,
  Input,
  Modal,
  Select,
  Textarea,
} from "@prismshadow/penguin-ui";
import {
  stageName,
  statuses,
  type Board,
  type Copy,
  type Editor,
  type Status,
} from "./model";

export interface Draft {
  title: string;
  description: string;
  stage: string;
  link: string;
  status: Status;
  assignee: string;
  due: string;
  revision: number;
}

export function RecordDialog({
  editor,
  board,
  initialStage,
  t,
  save,
  close,
  conflict,
  draft,
  dismiss,
}: {
  editor: Editor;
  board: Board;
  initialStage: string;
  t: Copy;
  close: () => void;
  conflict: boolean;
  draft?: Draft;
  dismiss: (draft: Draft) => void;
  save: (path: string, payload: object, method: string) => Promise<void>;
}) {
  const item = editor.mode === "item" ? editor.item : undefined;
  const kind = editor.mode === "item" ? editor.kind : "task";
  const nextStage =
    board.stages[board.stages.findIndex((s) => s.id === board.currentStage) + 1]
      ?.id;
  const [stage, setStage] = useState(
    draft?.stage ??
      item?.stage ??
      (editor.mode === "advance" ? (nextStage ?? "") : initialStage),
  );
  const [title, setTitle] = useState(
    draft?.title ??
      (editor.mode === "editBrief"
        ? (board.brief?.question ?? "")
        : (item?.title ?? "")),
  );
  const [description, setDescription] = useState(
    draft?.description ??
      (editor.mode === "editBrief"
        ? (board.brief?.plan ?? "")
        : (item?.description ?? "")),
  );
  const [link, setLink] = useState(draft?.link ?? item?.link ?? "");
  const [status, setStatus] = useState<Status>(
    draft?.status ?? item?.status ?? "todo",
  );
  const [assignee, setAssignee] = useState(
    draft?.assignee ?? item?.assignee ?? "",
  );
  const [due, setDue] = useState(draft?.due ?? item?.due ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [openedRevision] = useState(draft?.revision ?? board.revision);
  const stale = conflict || openedRevision !== board.revision;
  const heading =
    editor.mode === "item"
      ? item
        ? t.edit[kind]
        : t.add[kind]
      : t[editor.mode];
  const pickStage = (label: string) => (
    <Select
      label={label}
      aria-label={label}
      value={stage}
      onChange={(e) => setStage(e.target.value)}
    >
      {!stage && <option value="">—</option>}
      {board.stages
        .filter((s) => editor.mode !== "advance" || s.id !== board.currentStage)
        .map((s) => (
          <option key={s.id} value={s.id}>
            {stageName(s, t)}
          </option>
        ))}
    </Select>
  );

  async function submit() {
    if (busy || stale) return;
    setBusy(true);
    setError("");
    try {
      if (editor.mode === "editBrief")
        await save("/brief", { question: title, plan: description }, "PUT");
      else if (editor.mode === "advance")
        await save("/current-stage", { stage, note: description }, "POST");
      else if (editor.mode === "addStage")
        await save("/stages", { name: title }, "POST");
      else
        await save(
          item ? "/items/" + item.id : "/items",
          {
            type: kind,
            title,
            description,
            link,
            stage,
            status,
            assignee,
            due,
          },
          item ? "PUT" : "POST",
        );
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : t.failed);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      open
      widthClass="rw-editor sm:max-w-md"
      closeLabel={t.close}
      title={heading}
      onClose={() => {
        if (!busy)
          dismiss({
            title,
            description,
            stage,
            link,
            status,
            assignee,
            due,
            revision: openedRevision,
          });
      }}
      footer={
        <>
          <Button size="sm" disabled={busy} onClick={close}>
            {stale ? t.discard : t.cancel}
          </Button>
          <Button
            size="sm"
            variant="primary"
            disabled={stale || (editor.mode === "advance" && !stage)}
            loading={busy}
            type="submit"
            form="research-record-form"
          >
            {t.save}
          </Button>
        </>
      }
    >
      <form
        id="research-record-form"
        className="space-y-3"
        onKeyDown={(e) => {
          if (
            e.key === "Enter" &&
            (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229)
          )
            e.preventDefault();
        }}
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {(editor.mode === "addStage" || editor.mode === "item") && (
          <Input
            autoFocus
            label={editor.mode === "addStage" ? t.stageName : t.title}
            value={title}
            required
            maxLength={editor.mode === "addStage" ? 80 : 160}
            onChange={(e) => setTitle(e.target.value)}
          />
        )}
        {editor.mode === "editBrief" && (
          <>
            <Textarea
              autoFocus
              label={t.question}
              required
              maxLength={1000}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            <Textarea
              label={t.plan}
              maxLength={4000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </>
        )}
        {editor.mode === "advance" && (
          <>
            {pickStage(t.destination)}
            <Textarea
              label={t.reason}
              required
              value={description}
              maxLength={1200}
              onChange={(e) => setDescription(e.target.value)}
            />
          </>
        )}
        {editor.mode === "item" && (
          <>
            <div className="grid grid-cols-2 gap-3">
              {pickStage(t.stage)}
              {kind !== "output" && (
                <Select
                  label={t.state}
                  aria-label={t.state}
                  value={status}
                  onChange={(e) => setStatus(e.target.value as Status)}
                >
                  {statuses.map((s) => (
                    <option key={s} value={s}>
                      {t.status[s]}
                    </option>
                  ))}
                </Select>
              )}
            </div>
            <Textarea
              label={t.description[kind]}
              required={kind === "task" || !link.trim()}
              hint={kind !== "task" ? t.evidence : undefined}
              value={description}
              maxLength={4000}
              onChange={(e) => setDescription(e.target.value)}
            />
            <Input
              label={t.link}
              type="url"
              placeholder="https://"
              value={link}
              maxLength={2000}
              onChange={(e) => setLink(e.target.value)}
            />
            {kind !== "output" && (
              <div className="grid grid-cols-2 gap-3">
                {kind === "task" && (
                  <Select
                    label={t.assignee}
                    aria-label={t.assignee}
                    value={assignee}
                    onChange={(e) => setAssignee(e.target.value)}
                  >
                    <option value="">{t.unassigned}</option>
                    {assignee &&
                      !board.members.some((m) => m.userId === assignee) && (
                        <option value={assignee}>
                          {assignee} · {t.former}
                        </option>
                      )}
                    {board.members.map((m) => (
                      <option key={m.userId} value={m.userId}>
                        {m.userId}
                      </option>
                    ))}
                  </Select>
                )}
                <Input
                  label={t.due}
                  type="date"
                  value={due}
                  onChange={(e) => setDue(e.target.value)}
                />
              </div>
            )}
          </>
        )}
        {(error || stale) && (
          <p role="alert" className="text-sm text-tone-danger-fg">
            {stale ? t.conflict : error}
          </p>
        )}
      </form>
    </Modal>
  );
}
