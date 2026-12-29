// A studio's code as it was each time it worked, with a way back to each.
import type { StudioInfo, StudioSave } from "@workstation/protocol";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  ErrorLine,
  IconButton,
} from "@workstation/ui";
import { Undo2Icon } from "lucide-react";
import { useState } from "react";
import { refreshStudios } from "@/features/apps/studios/runtime.ts";
import { agoInWords } from "@/lib/ago.ts";
import { request } from "@/lib/api.ts";
import { useFetched } from "@/lib/use-fetched.ts";

export function StudioVersions({
  studio,
  onClose,
}: {
  studio: StudioInfo;
  onClose: () => void;
}) {
  const path = `/api/studios/${studio.id}/saves`;
  const { value, failed, reload } = useFetched<{ saves: StudioSave[] }>(path);
  const [problem, setProblem] = useState<string>();
  const [going, setGoing] = useState(false);
  const back = async (save: StudioSave) => {
    setGoing(true);
    const answer = await request<{ left: string[] }>(
      "POST",
      `${path}/${save.id}/back`,
    );
    setGoing(false);
    setProblem(
      !answer.ok
        ? answer.problem
        : answer.value.left.length === 0
          ? undefined
          : `These did not go back: ${answer.value.left.join(", ")}`,
    );
    reload();
    await refreshStudios();
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{`Earlier versions of ${studio.name}`}</DialogTitle>
          <DialogDescription>Its data stays as it is.</DialogDescription>
        </DialogHeader>
        <ErrorLine className="text-sm">
          {failed ? "Core did not answer. Is it running?" : problem}
        </ErrorLine>
        {value?.saves.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            None yet. One is kept each time it works.
          </p>
        ) : null}
        <ul className="-mx-2 flex max-h-96 flex-col overflow-y-auto">
          {value?.saves.map((save) => (
            <li
              key={save.id}
              className="flex min-h-11 items-center gap-3 rounded-lg px-2 py-1.5 text-sm hover:bg-accent"
            >
              <div className="flex min-w-0 flex-1 flex-col">
                <span
                  className="flex items-baseline gap-2"
                  title={new Date(save.at).toLocaleString()}
                >
                  {agoInWords(save.at, Date.now())}
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {save.version}
                    {save.worked ? "" : " · before going back"}
                  </span>
                </span>
                {save.files.length === 0 ? null : (
                  <span className="truncate text-xs text-muted-foreground">
                    {save.files.join(", ")}
                    {save.more === 0 ? "" : ` and ${save.more} more`}
                  </span>
                )}
              </div>
              {save.now ? (
                <span className="px-2 text-xs text-muted-foreground">Now</span>
              ) : (
                <IconButton
                  label="Go back to this"
                  disabled={going}
                  onClick={() => void back(save)}
                >
                  <Undo2Icon />
                </IconButton>
              )}
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
