// Everything the branch a conversation works on changes, to read before it is merged, with comments for the agent.
import type { BranchChanges } from "@workstation/protocol";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  ErrorLine,
  Spinner,
} from "@workstation/ui";
import { useFetched } from "@/lib/use-fetched.ts";
import { askedBranch } from "@/state/conversations/changes.ts";
import { ChangedFile, KIND } from "./ChangedFile.tsx";
import { SendComments, useComments } from "./DiffLines.tsx";

const NOTHING: BranchChanges["files"] = [];

/** Mounted once; opens for the conversation `askedBranch` names. */
export function BranchDialog() {
  const id = askedBranch.use();
  return id === undefined ? null : <Branch key={id} id={id} />;
}

function Branch({ id }: { id: number }) {
  const base = `/api/conversations/${id}/branch`;
  const { value, failed } = useFetched<BranchChanges>(base);
  const comments = useComments(`branch:${id}`);
  const files = value?.files ?? NOTHING;
  const sum = (key: "added" | "removed") =>
    files.reduce((all, file) => all + (file[key] ?? 0), 0);
  const branch = value?.branch ?? "this branch";
  const close = () => askedBranch.set(undefined);
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent size="xl" className="gap-0 p-0">
        <DialogHeader className="px-5 pt-5 pb-3">
          <DialogTitle className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            {value === undefined
              ? "Changes"
              : value.against === undefined
                ? "Uncommitted changes"
                : `${value.branch ?? "Detached"} since ${value.against}`}
            {value === undefined ? null : (
              <span className="text-xs font-normal text-muted-foreground tabular-nums">
                {value.against === undefined
                  ? null
                  : `${value.commits} ${value.commits === 1 ? "commit" : "commits"} · `}
                {files.length + value.more}{" "}
                {files.length + value.more === 1 ? "file" : "files"} ·{" "}
                <span className="text-success">+{sum("added")}</span>{" "}
                <span className="text-destructive">−{sum("removed")}</span>
              </span>
            )}
          </DialogTitle>
        </DialogHeader>
        <div className="max-h-[65dvh] min-h-16 overflow-y-auto px-3 pb-2">
          {failed ? (
            <ErrorLine className="px-2">There is no branch to read.</ErrorLine>
          ) : value === undefined ? (
            <Spinner className="mx-auto my-6" />
          ) : files.length === 0 ? (
            <p className="px-2 text-sm text-muted-foreground">No changes.</p>
          ) : (
            <ul className="flex flex-col">
              {files.map((file) => (
                <ChangedFile
                  key={file.path}
                  path={file.path}
                  name={file.path}
                  note={KIND[file.kind]}
                  added={file.added}
                  removed={file.removed}
                  url={`${base}/diff?path=${encodeURIComponent(file.path)}`}
                  comments={comments}
                />
              ))}
            </ul>
          )}
          {(value?.more ?? 0) === 0 ? null : (
            <p className="px-2 py-1 text-xs text-muted-foreground">
              And {value?.more} more files.
            </p>
          )}
        </div>
        <div className="flex min-h-14 items-center justify-end px-5 pb-4">
          <SendComments
            comments={comments}
            about={`About the changes on ${branch}:`}
            onDone={close}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
