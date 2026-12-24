// A newer version, from its notice in the status bar and from Preferences, About: what is new in it, and Update, which
// has Core fetch or build it, try it and move to it (apps/core/src/machine/updates.ts).
import type { UpdateCheck } from "@workstation/protocol";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@workstation/ui";
import {
  ArrowUpCircleIcon,
  ExternalLinkIcon,
  SparklesIcon,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { Markdown } from "@/components/Markdown.tsx";
import { call } from "@/lib/api.ts";

/** What there is to move to, in a few words. */
export const newerText = ({
  release,
  latest,
  version = release && latest,
  ahead,
  upstream,
}: UpdateCheck) =>
  version === undefined
    ? `${ahead ?? "New"} ${ahead === 1 ? "change" : "changes"} on ${upstream ?? "its source"}, up to ${latest ?? "now"}.`
    : `${version} is available.`;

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
  const { release, notes, latest, version = latest, ahead } = update ?? {};
  const start = async () => {
    setBusy(true);
    setProblem(await call("POST", "/api/about/update"));
    setBusy(false);
    reload();
  };
  const updateButton = (
    <Button size="sm" disabled={busy || running} onClick={() => void start()}>
      <ArrowUpCircleIcon />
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
              <DialogTitle>{`What's new in ${version}`}</DialogTitle>
              <DialogDescription>
                {release === undefined
                  ? `${ahead} ${ahead === 1 ? "change" : "changes"}, up to ${latest}. Update builds it on this computer.`
                  : new Date(release.at).toLocaleString()}
              </DialogDescription>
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
