// A newer version, from its notice in the status bar and from Preferences, System: what is new in it, and Update, which
// has Core fetch it, try it and move to it (apps/core/src/machine/updates.ts).
import type { UpdateCheck } from "@workstation/protocol";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Spinner,
} from "@workstation/ui";
import {
  ArrowUpCircleIcon,
  ExternalLinkIcon,
  SparklesIcon,
} from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { Markdown } from "@/components/Markdown.tsx";
import { call } from "@/lib/api.ts";
import { createStore } from "@/lib/store.ts";
import { useFetched } from "@/lib/use-fetched.ts";

/** What there is to move to, in a few words. */
export const newerText = ({ latest }: UpdateCheck) =>
  `${latest ?? "A newer version"} is available.`;

/** What happens while an update runs. */
export const UPDATING =
  "Getting the new version ready and trying it. Then Workstation restarts.";

/** Whether an update runs, for every place that shows one: when one of them learns it, the others look at once. */
const updating = createStore(false);

/** What Core last found, read every `idle` ms, and often while an update runs; `again` as in `useFetched`. */
export function useUpdateCheck(again = "", idle = 60_000) {
  const running = updating.use();
  const check = useFetched<UpdateCheck>(
    "/api/about/updates",
    running ? Math.min(idle, 5_000) : idle,
    `${again} ${running}`,
  );
  const { value } = check;
  useEffect(() => {
    if (value !== undefined) updating.set(value.running === true);
  }, [value]);
  return check;
}

export function useUpdate(
  update: UpdateCheck | undefined,
  /** Reads it again. */
  reload: () => void,
): {
  /** What's new and Update; nothing while there is no newer version. */
  buttons: ReactNode;
  /** What is new. Apart from the buttons: a pop-up they are in closes. */
  dialog: ReactNode;
  /** Why it did not start. */
  problem: string | undefined;
} {
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const running = update?.running === true;
  const { release, notes, latest } = update ?? {};
  const start = async () => {
    setBusy(true);
    const refused = await call("POST", "/api/about/update");
    setProblem(refused);
    setBusy(false);
    if (refused === undefined) updating.set(true);
    reload();
  };
  const updateButton = (
    <Button size="sm" disabled={busy || running} onClick={() => void start()}>
      {busy || running ? <Spinner /> : <ArrowUpCircleIcon />}
      {running ? "Updating" : "Update"}
    </Button>
  );
  return {
    buttons:
      update?.status !== "behind" && !running ? null : (
        <span className="inline-flex items-center gap-1">
          {notes === undefined ? null : (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setReading(true)}
            >
              <SparklesIcon />
              What's new
            </Button>
          )}
          {updateButton}
        </span>
      ),
    dialog:
      notes === undefined ? null : (
        <Dialog open={reading} onOpenChange={setReading}>
          <DialogContent className="sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle>{`What's new in ${latest}`}</DialogTitle>
              {release === undefined ? null : (
                <DialogDescription>
                  {new Date(release.at).toLocaleString()}
                </DialogDescription>
              )}
            </DialogHeader>
            <div className="max-h-[60vh] overflow-y-auto text-sm">
              <Markdown text={notes} />
            </div>
            <div className="flex items-center justify-end gap-1">
              {release === undefined ? null : (
                <Button
                  variant="outline"
                  size="sm"
                  nativeButton={false}
                  render={
                    <a
                      href={release.url}
                      target="_blank"
                      rel="noopener noreferrer"
                    />
                  }
                >
                  <ExternalLinkIcon />
                  On GitHub
                </Button>
              )}
              {updateButton}
            </div>
          </DialogContent>
        </Dialog>
      ),
    problem,
  };
}
