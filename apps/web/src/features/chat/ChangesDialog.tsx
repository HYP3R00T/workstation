// What one turn changed in files: each file's lines, how it stands now, and putting it back or doing it again.
import type { ChangeState, TurnChanges, TurnFile } from "@workstation/protocol";
import {
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  ErrorLine,
  Hint,
  IconButton,
  InfoTip,
  Spinner,
} from "@workstation/ui";
import {
  ChevronDownIcon,
  ChevronRightIcon,
  CodeXmlIcon,
  Redo2Icon,
  Undo2Icon,
} from "lucide-react";
import { useState } from "react";
import { FileTypeIcon } from "@/features/files/FileTypeIcon.tsx";
import { call, request } from "@/lib/api.ts";
import { onCoreMachine } from "@/lib/same-machine.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { askedChanges } from "@/state/changes.ts";

/** How a file stands, when it is not simply as the agent left it. */
const STANDS: Record<ChangeState, string | undefined> = {
  done: undefined,
  undone: "undone",
  since: "changed since",
  between: "also changed by you or another",
  shared: "another agent worked here too",
};

const KIND = { added: "new", changed: undefined, removed: "removed" };

export function DiffLines({ url }: { url: string }) {
  const { value, failed } = useFetched<{ diff?: string }>(url);
  if (failed)
    return <ErrorLine className="px-3 py-2">It is no longer kept.</ErrorLine>;
  if (value === undefined) return <Spinner className="mx-auto my-3" />;
  if (!value.diff)
    return (
      <p className="px-3 py-2 text-xs text-muted-foreground">
        {value.diff === undefined ? "Not text." : "No lines changed."}
      </p>
    );
  return <Lines diff={value.diff} />;
}

/** The lines of a difference, as git writes them. */
export function Lines({ diff }: { diff: string }) {
  return (
    <pre className="max-h-96 overflow-auto rounded-md bg-muted/40 py-2 font-mono text-xs leading-5">
      {diff
        .trimEnd()
        .split("\n")
        .map((line, index) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: the lines of a read diff never move
            key={index}
            className={cn(
              "block min-w-max px-3",
              line.startsWith("+") && "bg-success/10 text-success",
              line.startsWith("-") && "bg-destructive/10 text-destructive",
              line.startsWith("@@") && "text-muted-foreground",
            )}
          >
            {line === "" ? " " : line}
          </span>
        ))}
    </pre>
  );
}

function Row({
  file,
  base,
  query,
  onUndo,
}: {
  file: TurnFile;
  base: string;
  query: string;
  onUndo: (redo: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const note = STANDS[file.state] ?? KIND[file.kind];
  const undone = file.state === "undone";
  const stuck = file.state === "since" || file.state === "between";
  return (
    <li>
      <div className="flex items-center gap-1 rounded-md pr-1 hover:bg-muted/50">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-3.5 [&_svg]:shrink-0 [&_svg]:text-muted-foreground"
        >
          {open ? <ChevronDownIcon /> : <ChevronRightIcon />}
          <FileTypeIcon path={file.path} />
          <Hint
            label={file.path}
            whenCut
            render={
              <span
                className={cn(
                  "min-w-0 truncate font-mono text-xs",
                  undone && "text-muted-foreground line-through",
                )}
              />
            }
          >
            {file.name}
          </Hint>
          {note === undefined ? null : (
            <span className="shrink-0 text-xs text-muted-foreground">
              {note}
            </span>
          )}
          {file.added === undefined ? null : (
            <span className="ml-auto shrink-0 text-xs tabular-nums">
              <span className="text-success">+{file.added}</span>{" "}
              <span className="text-destructive">−{file.removed}</span>
            </span>
          )}
        </button>
        {onCoreMachine() && file.kind !== "removed" && !undone ? (
          <IconButton
            label="Open in editor"
            onClick={() =>
              void call("POST", "/api/open-in", {
                kind: "editor",
                folder: file.path.slice(0, -file.name.length - 1) || "/",
                file: file.path,
              })
            }
          >
            <CodeXmlIcon />
          </IconButton>
        ) : null}
        <IconButton
          label={
            stuck
              ? "Someone changed it too, so it stays"
              : undone
                ? "Do it again"
                : "Undo"
          }
          disabled={stuck}
          onClick={() => onUndo(undone)}
        >
          {undone ? <Redo2Icon /> : <Undo2Icon />}
        </IconButton>
      </div>
      {open ? (
        <div className="px-2 pb-2">
          <DiffLines
            url={`${base}/diff?${query}&path=${encodeURIComponent(file.path)}`}
          />
        </div>
      ) : null}
    </li>
  );
}

/** Mounted once; opens on the turn `askedChanges` names. */
export function ChangesDialog() {
  const asked = askedChanges.use();
  return asked === undefined ? null : (
    <Changes key={`${asked.conversationId}:${asked.from}`} {...asked} />
  );
}

function Changes({
  conversationId,
  from,
  to,
}: {
  conversationId: number;
  from: number;
  to?: number;
}) {
  const base = `/api/conversations/${conversationId}/changes`;
  const query = `from=${from}${to === undefined ? "" : `&to=${to}`}`;
  const { value, failed } = useFetched<TurnChanges>(`${base}/turn?${query}`);
  const [after, setAfter] = useState<TurnChanges>();
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const shown = after ?? value;
  const undo = async (redo: boolean, paths?: string[]) => {
    setBusy(true);
    setProblem(undefined);
    const answer = await request<TurnChanges>("POST", `${base}/undo`, {
      from,
      ...(to === undefined ? {} : { to }),
      ...(paths === undefined ? {} : { paths }),
      redo,
    });
    setBusy(false);
    if (answer.ok) setAfter(answer.value);
    else setProblem(answer.problem);
  };
  const count = (state: ChangeState) =>
    (shown?.files ?? []).filter((file) => file.state === state).length;
  const total = shown?.files.length ?? 0;
  const done = count("done");
  const undone = count("undone");
  return (
    <Dialog open onOpenChange={(open) => !open && askedChanges.set(undefined)}>
      <DialogContent size="xl" className="gap-0 p-0">
        <DialogHeader className="px-5 pt-5 pb-3">
          <DialogTitle className="flex items-center gap-1.5">
            Changed files
            {(shown?.leftOut.length ?? 0) === 0 ? null : (
              <InfoTip label="Not kept">{`Cannot be undone: ${shown?.leftOut.join(" ")}`}</InfoTip>
            )}
          </DialogTitle>
        </DialogHeader>
        <div className="max-h-[65dvh] min-h-16 overflow-y-auto px-3 pb-2">
          {failed ? (
            <ErrorLine className="px-2">They could not be read.</ErrorLine>
          ) : shown === undefined ? (
            <Spinner className="mx-auto my-6" />
          ) : total === 0 ? (
            <p className="px-2 text-sm text-muted-foreground">
              Nothing that can be undone.
            </p>
          ) : (
            <ul className="flex flex-col">
              {shown.files.map((file) => (
                <Row
                  key={file.path}
                  file={file}
                  base={base}
                  query={query}
                  onUndo={(redo) => void undo(redo, [file.path])}
                />
              ))}
            </ul>
          )}
        </div>
        <div className="flex min-h-14 items-center justify-end gap-2 px-5 pb-4">
          {problem === undefined ? null : (
            <ErrorLine className="mr-auto">{problem}</ErrorLine>
          )}
          {undone === 0 ? null : (
            <Button
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={() => void undo(true)}
            >
              <Redo2Icon />
              Do {undone === total ? "all" : undone} again
            </Button>
          )}
          {done === 0 ? null : (
            <Button size="sm" disabled={busy} onClick={() => void undo(false)}>
              <Undo2Icon />
              Undo {done === total ? "all" : `${done} of ${total}`}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
