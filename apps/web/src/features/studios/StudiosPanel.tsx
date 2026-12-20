// The studios switched on, in the secondary sidebar: each one's screens, to open in the main area beside the chat, and
// its project's conversations. Studios are found and switched on in Preferences, Studios.

import {
  Button,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  IconButton,
} from "@workstation/ui";
import { LayoutGridIcon, MonitorIcon, SettingsIcon } from "lucide-react";
import { useEffect } from "react";
import { useShell } from "@/app/shell.tsx";
import { openStudio, refreshStudios, useStudios } from "./runtime.ts";

const ITEM =
  "h-7 w-full justify-start gap-2 rounded-md px-2 text-xs font-normal hover:bg-sidebar-accent aria-[current=page]:bg-sidebar-accent aria-[current=page]:font-medium aria-[current=page]:text-sidebar-accent-foreground";

export function StudiosPanel({
  machineName,
  onChoose,
}: {
  machineName: string;
  onChoose?: () => void;
}) {
  const shell = useShell();
  const { list, loaded, view } = useStudios();
  useEffect(() => void refreshStudios(), []);
  const on = list?.studios.filter((studio) => studio.enabled) ?? [];
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-10 shrink-0 items-center justify-between pr-1.5 pl-3">
        <h2 className="text-xs font-medium text-muted-foreground">Studios</h2>
        <IconButton
          label="Studios in Preferences"
          onClick={() => shell.openPreferences("studios")}
        >
          <SettingsIcon />
        </IconButton>
      </div>
      {on.length === 0 ? (
        <Empty className="pb-24">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <LayoutGridIcon />
            </EmptyMedia>
            <EmptyTitle>No studios on</EmptyTitle>
            <EmptyDescription>{`Switch a studio on in Preferences to open it here. Studios on ${machineName} are listed there.`}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <nav
          aria-label="Studios"
          className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-1.5 pb-3"
        >
          {on.map((studio) => {
            const screens = loaded[studio.id]?.screens ?? [];
            return (
              <section key={studio.id} aria-label={studio.name}>
                <h3 className="flex items-center gap-1.5 px-2 pb-1 text-[11px] font-medium text-muted-foreground">
                  <LayoutGridIcon className="size-3" />
                  <span className="truncate">{studio.name}</span>
                </h3>
                <ul className="flex flex-col gap-0.5">
                  {screens.map((screen) => (
                    <li key={screen.id}>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-current={
                          view?.studio === studio.id &&
                          view.screen === screen.id
                            ? "page"
                            : undefined
                        }
                        onClick={() => {
                          openStudio({
                            studio: studio.id,
                            screen: screen.id,
                            params: {},
                          });
                          onChoose?.();
                        }}
                        className={ITEM}
                      >
                        <MonitorIcon />
                        <span className="truncate">{screen.title}</span>
                      </Button>
                    </li>
                  ))}
                  {screens.length === 0 ? (
                    <li className="px-2 text-xs text-muted-foreground">
                      {loaded[studio.id]?.error ??
                        studio.error ??
                        "No screens."}
                    </li>
                  ) : null}
                </ul>
              </section>
            );
          })}
        </nav>
      )}
    </div>
  );
}
