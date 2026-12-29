// What one turn changed in files: each file's lines, how it stands now, and putting it back or doing it again.
import type { ChangeState, TurnChanges, TurnFile } from "@workstation/protocol";
import {
  Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  ErrorLine,
  IconButton,
  InfoTip,
  Spinner,
} from "@workstation/ui";
import { CodeXmlIcon, Redo2Icon, Undo2Icon } from "lucide-react";
import { useState } from "react";
import { call, request } from "@/lib/api.ts";
import { onCoreMachine } from "@/lib/same-machine.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { askedChanges } from "@/state/conversations/changes.ts";
import { ChangedFile, KIND } from "./ChangedFile.tsx";
import { type Comments, SendComments, useComments } from "./DiffLines.tsx";

/** How a file stands, when it is not simply as the agent left it. */
const STANDS: Record<ChangeState, string | undefined> = {
  done: undefined,
  undone: "undone",
  since: "changed since",
  between: "also changed by you or another",
  shared: "another agent worked here too",
};

function Row({
  file,
  url,
  comments,
  onUndo,
}: {
  file: TurnFile;
  url: string;
  comments: Comments;
  onUndo: (redo: boolean) => void;
}) {
  const undone = file.state === "undone";
  const stuck = file.state === "since" || file.state === "between";
  return (
    <ChangedFile
      path={file.path}
      name={file.name}
      note={STANDS[file.state] ?? KIND[file.kind]}
      undone={undone}
      added={file.added}
      removed={file.removed}
      url={url}
      comments={comments}
    >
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
    </ChangedFile>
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
  const comments = useComments(`turn:${conversationId}:${from}`);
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
                  url={`${base}/diff?${query}&path=${encodeURIComponent(file.path)}`}
                  comments={comments}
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
          <SendComments
            comments={comments}
            about="About what you changed:"
            onDone={() => askedChanges.set(undefined)}
          />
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
