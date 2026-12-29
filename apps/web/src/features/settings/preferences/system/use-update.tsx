// A newer version, from its notice in the status bar and from Preferences, System: what is new in it, and Update, which
// has Core fetch it, try it and move to it (apps/core/src/install/running/updates.ts).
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
import { useFetched } from "@/lib/use-fetched.ts";
import { heardOfUpdate, startUpdating, updating } from "./updating.ts";

/** What there is to move to, in a few words. */
export const newerText = ({ latest }: UpdateCheck) =>
  `${latest ?? "A newer version"} is available.`;

/** What happens while an update runs. */
export const UPDATING =
  "Getting the new version ready and trying it. Then Workstation restarts.";

/** How long Core may give no answer during an update before that is no update any more. */
const GIVES_UP_MS = 10 * 60_000;

const heard = ({ running }: UpdateCheck, askedAt: number) =>
  heardOfUpdate(running === true, askedAt);

/**
 * What Core last found, read every `idle` ms, and often while an update runs; `again` as in `useFetched`. Whether one
 * runs is the same everywhere at every moment (features/settings/preferences/system/updating.ts), also in `value`.
 */
export function useUpdateCheck(again = "", idle = 60_000) {
  const running = updating.use();
  const check = useFetched<UpdateCheck>(
    "/api/about/updates",
    running ? Math.min(idle, 5_000) : idle,
    `${again} ${running}`,
    heard,
  );
  const { value, failed } = check;
  useEffect(() => {
    if (!running || !failed) return;
    const timer = setTimeout(() => updating.set(false), GIVES_UP_MS);
    return () => clearTimeout(timer);
  }, [running, failed]);
  return { ...check, running, value: value && { ...value, running } };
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
  const [problem, setProblem] = useState<string>();
  const running = update?.running === true;
  const { release, notes, latest } = update ?? {};
  const start = async () => {
    setProblem(undefined);
    setProblem(await startUpdating(() => call("POST", "/api/about/update")));
    reload();
  };
  const updateButton = (
    <Button size="sm" disabled={running} onClick={() => void start()}>
      {running ? <Spinner /> : <ArrowUpCircleIcon />}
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
