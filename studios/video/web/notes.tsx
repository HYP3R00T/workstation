// One note on a video, and the question before a video is finished.
import { DialogShell, IconButton } from "@workstation/ui";
import { CheckIcon, CircleIcon, Trash2Icon } from "lucide-react";
import { useEffect, useState } from "react";
import type { Note, Video } from "../core/state.ts";
import { clock, ctx, errorText } from "./ctx.ts";

export function NoteRow({
  video,
  note,
  current,
  onSeek,
}: {
  video: Video;
  note: Note;
  current: boolean;
  onSeek: (at: number) => void;
}) {
  const done = note.status === "done";
  return (
    <li
      className={`group flex gap-2 rounded-lg px-2 py-2 ${current ? "bg-muted/60" : ""}`}
    >
      <button
        type="button"
        aria-label={done ? "Open it again" : "Mark it done"}
        className="mt-0.5 text-muted-foreground hover:text-foreground"
        onClick={() =>
          void ctx.api.put("/notes", {
            video: video.id,
            note: note.id,
            status: done ? "open" : "done",
          })
        }
      >
        {done ? (
          <CheckIcon className="size-4 text-primary" />
        ) : (
          <CircleIcon className="size-4" />
        )}
      </button>
      <div className="min-w-0 flex-1">
        <button
          type="button"
          className="font-mono text-primary text-xs tabular-nums hover:underline"
          onClick={() => onSeek(note.at)}
        >
          {clock(note.at)}
        </button>
        <p
          className={`whitespace-pre-wrap text-sm ${done ? "text-muted-foreground line-through" : ""}`}
        >
          {note.text}
        </p>
        {note.reply === undefined ? null : (
          <p className="mt-1 text-muted-foreground text-xs">
            Agent: {note.reply}
          </p>
        )}
      </div>
      <IconButton
        danger
        label="Delete the note"
        className="opacity-0 group-hover:opacity-100"
        onClick={() =>
          void ctx.api.post("/notes/remove", {
            video: video.id,
            note: note.id,
          })
        }
      >
        <Trash2Icon />
      </IconButton>
    </li>
  );
}

export function FinishDialog({
  video,
  open,
  onClose,
}: {
  video: Video;
  open: boolean;
  onClose: () => void;
}) {
  const [remove, setRemove] = useState<{ n: number; path: string }[]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  useEffect(() => {
    if (!open) return;
    setRemove(undefined);
    void ctx.api
      .post<{ remove: { n: number; path: string }[] }>("/finish", {
        video: video.id,
      })
      .then((value) => setRemove(value.remove))
      .catch((reason) => setError(errorText(reason)));
  }, [open, video.id]);
  return (
    <DialogShell
      open={open}
      onClose={onClose}
      title={`Finish ${video.title}`}
      description="The original and the last version are kept. The versions between, and their notes, are deleted."
      submitLabel="Finish"
      destructive={(remove?.length ?? 0) > 0}
      submitDisabled={remove === undefined}
      busy={busy}
      {...(error === undefined ? {} : { error })}
      onSubmit={() => {
        setBusy(true);
        void ctx.api
          .post<{ failed: string[] }>("/finish", {
            video: video.id,
            remove: true,
          })
          .then((value) => {
            if (value.failed.length > 0)
              setError(`Could not delete ${value.failed.join(", ")}`);
            else onClose();
          })
          .catch((reason) => setError(errorText(reason)))
          .finally(() => setBusy(false));
      }}
    >
      {remove === undefined ? null : remove.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          There is nothing between to delete.
        </p>
      ) : (
        <ul className="flex flex-col gap-1 text-sm">
          {remove.map((item) => (
            <li key={item.n} className="truncate font-mono text-xs">
              v{item.n}: {item.path}
            </li>
          ))}
        </ul>
      )}
    </DialogShell>
  );
}
