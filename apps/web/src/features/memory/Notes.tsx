// What a coordinator remembers: Athena's own notes ("global") or a project coordinator's. They keep them with their
// remember and forget tools; here the owner reads, rewrites, adds and drops them. Core puts every note in that
// coordinator's instructions, so a change here is what they know from their next answer.
import type { MemoryNote, Workspace } from "@workstation/protocol";
import { cn, Hint } from "@workstation/ui";
import { PlusIcon, XIcon } from "lucide-react";
import { useState } from "react";
import { call } from "@/lib/api.ts";

const notesApi = {
  add: (scope: string, text: string) =>
    call("POST", "/api/notes", { scope, text }),
  edit: (id: string, text: string) =>
    call("PATCH", `/api/notes/${id}`, { text }),
  drop: (id: string) => call("DELETE", `/api/notes/${id}`),
};

export function notesFor(
  workspace: Workspace | undefined,
  scope: string,
): MemoryNote[] {
  return (workspace?.notes ?? []).filter((note) => note.scope === scope);
}

export function Notes({
  workspace,
  scope,
  empty = "Nothing yet. They keep notes as they learn how you work.",
  compact = false,
}: {
  workspace: Workspace | undefined;
  scope: string;
  empty?: string;
  compact?: boolean;
}) {
  const notes = notesFor(workspace, scope);
  const [adding, setAdding] = useState("");
  const add = () => {
    const text = adding.trim();
    if (text === "") return;
    setAdding("");
    void notesApi.add(scope, text);
  };
  return (
    <div className="flex flex-col gap-1">
      {notes.length === 0 ? (
        <p className="px-1 text-xs text-muted-foreground">{empty}</p>
      ) : (
        <ul className="flex flex-col gap-px">
          {notes.map((note) => (
            <Note
              key={`${note.id} ${note.text}`}
              note={note}
              compact={compact}
            />
          ))}
        </ul>
      )}
      <div className="flex items-center gap-1 rounded-md px-1 focus-within:bg-muted/60">
        <PlusIcon className="size-3.5 shrink-0 text-muted-foreground" />
        <input
          value={adding}
          aria-label="Add a note"
          placeholder="Add a note"
          maxLength={2000}
          onChange={(event) => setAdding(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") add();
          }}
          onBlur={add}
          className="h-7 min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-muted-foreground"
        />
      </div>
    </div>
  );
}

function Note({ note, compact }: { note: MemoryNote; compact: boolean }) {
  const [text, setText] = useState(note.text);
  const save = () => {
    const next = text.trim();
    if (next === "") void notesApi.drop(note.id);
    else if (next !== note.text) void notesApi.edit(note.id, next);
  };
  return (
    <li className="group flex items-start gap-1 rounded-md px-1 hover:bg-muted/60 focus-within:bg-muted/60">
      <span className="mt-[9px] size-1 shrink-0 rounded-full bg-muted-foreground/60" />
      <textarea
        value={text}
        rows={1}
        aria-label="Note"
        onChange={(event) => setText(event.target.value)}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            event.currentTarget.blur();
          }
          if (event.key === "Escape") {
            setText(note.text);
            event.currentTarget.blur();
          }
        }}
        className={cn(
          "field-sizing-content min-w-0 flex-1 resize-none bg-transparent py-1 text-xs outline-none",
          compact && "line-clamp-3 focus:line-clamp-none",
        )}
      />
      <Hint
        label="Forget"
        render={
          <button
            type="button"
            aria-label="Forget this note"
            onClick={() => void notesApi.drop(note.id)}
            className="mt-0.5 grid size-6 shrink-0 place-items-center rounded text-muted-foreground opacity-0 outline-none group-hover:opacity-100 pointer-coarse:opacity-100 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-3.5"
          />
        }
      >
        <XIcon />
      </Hint>
    </li>
  );
}
