// What a studio keeps: its data as a file, saved from here or put back, on this computer or another, and its code as it
// was earlier.
import type { StudioInfo } from "@workstation/protocol";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  IconButton,
} from "@workstation/ui";
import {
  DownloadIcon,
  EllipsisIcon,
  HistoryIcon,
  RefreshCwIcon,
  Share2Icon,
  Trash2Icon,
  UploadIcon,
} from "lucide-react";
import { useRef, useState } from "react";
import { ConfirmDialog } from "@/components/dialogs.tsx";
import { refreshStudios } from "@/features/studios/runtime.ts";
import { request } from "@/lib/api.ts";
import { pageHeaders } from "@/lib/page-key.ts";
import { notify } from "@/state/notice.ts";
import { AddOnDialog } from "./AddOnDialog.tsx";
import { ShareDialog } from "./ShareDialog.tsx";
import { StudioVersions } from "./StudioVersions.tsx";

export function StudioData({ studio }: { studio: StudioInfo }) {
  const path = `/api/studios/${studio.id}/data`;
  const input = useRef<HTMLInputElement>(null);
  const [earlier, setEarlier] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [chosen, setChosen] = useState<File>();
  const put = async (file: File): Promise<string | undefined> => {
    const response = await fetch(path, {
      method: "POST",
      headers: {
        ...pageHeaders(),
        "content-type": "application/octet-stream",
      },
      body: file,
    }).catch(() => undefined);
    if (response === undefined) return "Core did not answer. Is it running?";
    const answer = (await response.json()) as { error?: string; old: string };
    if (!response.ok) return answer.error;
    notify({ text: `Imported. The old data is in ${answer.old}` });
    return undefined;
  };
  const remove = async (): Promise<string | undefined> => {
    const answer = await request<{ aside: string[] }>(
      "DELETE",
      `/api/studios/${studio.id}`,
    );
    if (!answer.ok) return answer.problem;
    notify({ text: `Removed. Put aside: ${answer.value.aside.join(", ")}` });
    await refreshStudios();
    return undefined;
  };
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<IconButton label={`More for ${studio.name}`} />}
        >
          <EllipsisIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuItem onClick={() => setEarlier(true)}>
            <HistoryIcon />
            Earlier versions…
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => {
              const link = document.createElement("a");
              link.href = path;
              link.download = "";
              link.click();
            }}
          >
            <DownloadIcon />
            Export data
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => input.current?.click()}>
            <UploadIcon />
            Import data…
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setSharing(true)}>
            <Share2Icon />
            Share…
          </DropdownMenuItem>
          {studio.from === undefined ? null : (
            <>
              <DropdownMenuItem onClick={() => setUpdating(true)}>
                <RefreshCwIcon />
                Look for an update…
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setRemoving(true)}>
                <Trash2Icon />
                Remove…
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <input
        ref={input}
        type="file"
        accept=".gz"
        hidden
        aria-label={`Data for ${studio.name}`}
        onChange={(event) => {
          setChosen(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
      {earlier ? (
        <StudioVersions studio={studio} onClose={() => setEarlier(false)} />
      ) : null}
      {sharing ? (
        <ShareDialog studio={studio} onClose={() => setSharing(false)} />
      ) : null}
      {updating ? (
        <AddOnDialog update={studio} onClose={() => setUpdating(false)} />
      ) : null}
      <ConfirmDialog
        spec={
          removing
            ? {
                title: `Remove ${studio.name}?`,
                description:
                  "Its settings and keys are deleted. Its code and data are put aside, not deleted.",
                confirm: "Remove",
                run: remove,
              }
            : undefined
        }
        onClose={() => setRemoving(false)}
      />
      <ConfirmDialog
        spec={
          chosen === undefined
            ? undefined
            : {
                title: `Replace the data of ${studio.name}?`,
                description: `${chosen.name} takes its place. The old data is kept in a folder beside it.`,
                confirm: "Replace",
                run: () => put(chosen),
              }
        }
        onClose={() => setChosen(undefined)}
      />
    </>
  );
}
