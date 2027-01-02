// The bell at the end of the status bar: every notification not cleared yet (state/news/notice-list.ts), each with what
// can be done about it, and cleared one by one or all at once. What needs an answer is in the Inbox too, which keeps it
// when it is cleared here.
import type { UpdateCheck } from "@workstation/protocol";
import {
  Button,
  cn,
  ErrorLine,
  IconButton,
  Popover,
  PopoverContent,
  PopoverTrigger,
  ToastIcon,
} from "@workstation/ui";
import { BellIcon, RotateCwIcon, XIcon } from "lucide-react";
import { type ReactNode, useEffect } from "react";
import { moveToNewer, useNewer } from "@/app/news/NewVersion.tsx";
import {
  newerText,
  type useUpdate,
} from "@/features/settings/preferences/system/use-update.tsx";
import { ago } from "@/lib/ago.ts";
import { useNow } from "@/lib/use-now.ts";
import { takeBackAll } from "@/state/news/notice.ts";
import {
  type Listed,
  listOpen,
  noticeList,
  unlist,
} from "@/state/news/notice-list.ts";
import { tell, useWays } from "@/state/news/notifications.ts";
import { revealSetting } from "@/state/settings/reveal.ts";
import { useShell } from "@/state/window/shell.ts";
import { PopupHeader, SEGMENT } from "./Readout.tsx";

const UPDATE = "update-available";
/** The newest version this browser told of: one that was cleared is not told again. */
const TOLD = "workstation.told-version";

/** Says once that a newer version can be had, and takes it back when there is none any more. */
function useUpdateNews(update: UpdateCheck | undefined): void {
  const ways = useWays();
  useEffect(() => {
    if (ways === undefined || update === undefined) return;
    if (update.status !== "behind") {
      if (update.running !== true) unlist([UPDATE]);
      return;
    }
    const version = update.latest ?? "";
    if (localStorage.getItem(TOLD) === version) return;
    localStorage.setItem(TOLD, version);
    const open = () => listOpen.set(true);
    tell(
      ways,
      {
        ...{ id: UPDATE, title: newerText(update), icon: "info" },
        text: "It is tried first. Then Workstation restarts, once running answers have ended.",
        opens: "update",
        action: { label: "Show", run: open },
      },
      { open },
    );
  }, [update, ways]);
}

export function Notices({
  update,
  newer,
  onOpen,
}: {
  update: UpdateCheck | undefined;
  newer: ReturnType<typeof useUpdate>;
  /** Opens a conversation. */
  onOpen: ((id: number) => void) | undefined;
}) {
  useUpdateNews(update);
  const all = noticeList.use();
  const open = listOpen.use();
  // The list says all that the toasts do, and stands where they are.
  useEffect(() => {
    if (open) takeBackAll();
  }, [open]);
  return (
    <Popover open={open} onOpenChange={listOpen.set}>
      <PopoverTrigger
        aria-label={
          all.length === 0 ? "Notifications" : `${all.length} notifications`
        }
        className={cn(SEGMENT, all.length > 0 && "text-foreground")}
      >
        <BellIcon className="size-3.5" />
        {all.length === 0 ? null : all.length}
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="end"
        sideOffset={6}
        className="flex max-h-[min(32rem,var(--available-height))] w-96 max-w-[calc(100vw-1rem)] flex-col gap-2 text-xs"
      >
        <div className="flex min-h-7 items-center justify-between">
          <PopupHeader title="Notifications" />
          {all.length === 0 ? null : (
            <Button variant="ghost" size="sm" onClick={() => unlist()}>
              Clear all
            </Button>
          )}
        </div>
        {all.length === 0 ? (
          <p className="text-muted-foreground">Nothing new.</p>
        ) : (
          <Rows
            all={all}
            onOpen={onOpen}
            update={
              <>
                {newer.buttons}
                <ErrorLine>{newer.problem}</ErrorLine>
              </>
            }
          />
        )}
      </PopoverContent>
    </Popover>
  );
}

function Rows({
  all,
  onOpen,
  update,
}: {
  all: readonly Listed[];
  onOpen: ((id: number) => void) | undefined;
  update: ReactNode;
}) {
  const now = useNow(30_000);
  const shell = useShell();
  const { app } = useNewer();
  const does = ({ id, opens }: Listed): ReactNode => {
    if (opens === "update") return update;
    if (opens === "restart")
      return (
        <Button size="sm" onClick={() => moveToNewer(app)}>
          <RotateCwIcon />
          {app ? "Restart" : "Reload"}
        </Button>
      );
    return (
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          listOpen.set(false);
          unlist([id]);
          if (opens === "activity") shell.selectActivity("activity");
          else if (opens === "skills") shell.openPreferences("skills");
          else if (opens === "dictation") {
            shell.openPreferences("providers");
            revealSetting("dictation.on");
          } else onOpen?.(opens.conversation);
        }}
      >
        Open
      </Button>
    );
  };
  return (
    <ul className="-mx-1 flex min-h-0 flex-col gap-1 overflow-y-auto">
      {all.map((item) => (
        <li
          key={item.id}
          className="grid grid-cols-[1rem_minmax(0,1fr)_auto] items-start gap-x-2 rounded-md bg-foreground/4 p-2"
        >
          <span className="flex h-7 items-center">
            <ToastIcon type={item.icon} />
          </span>
          <span className="flex min-h-7 items-center font-medium wrap-anywhere">
            {item.title}
          </span>
          <span className="flex items-center gap-1 text-muted-foreground tabular-nums">
            {ago(item.at, now)}
            <IconButton
              label={`Clear ${item.title}`}
              onClick={() => unlist([item.id])}
            >
              <XIcon />
            </IconButton>
          </span>
          <p className="col-start-2 line-clamp-4 text-muted-foreground wrap-anywhere">
            {item.text}
          </p>
          <div className="col-span-2 col-start-2 mt-2 flex flex-wrap items-center justify-end gap-2">
            {does(item)}
          </div>
        </li>
      ))}
    </ul>
  );
}
