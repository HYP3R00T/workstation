// The Studios side column. With none open it lists them by state (awake, asleep, off), each opening on a click. With
// one open it becomes that studio's own navigation: its name, its screens, and at the bottom whether its agent is
// listening, so the studio's screen keeps the whole main area.
import type { StudioInfo } from "@workstation/protocol";
import { cn, Hint, StatusIcon } from "@workstation/ui";
import { ChevronLeftIcon, MonitorIcon, PlusIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useShell } from "@/state/shell.ts";
import {
  closeStudio,
  openStudio,
  screensToCome,
  studiosWithScreens,
  useStudios,
} from "./runtime.ts";

/** A cover from the studio's name: two hues of the same seed, so each studio keeps its own. */
export function studioCover(name: string): string {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) % 360;
  return `linear-gradient(135deg, oklch(0.55 0.13 ${hash}), oklch(0.32 0.09 ${(hash + 60) % 360}))`;
}

function StudioBadge({
  name,
  className,
}: {
  name: string;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-5 shrink-0 place-items-center rounded-md text-[10px] font-semibold text-white",
        className,
      )}
      style={{ background: studioCover(name) }}
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

/** Whether it is awake, asleep or off, in a few words. */
function studioState(studio: StudioInfo): "awake" | "asleep" | "off" {
  if (!studio.enabled) return "off";
  return studio.running ? "awake" : "asleep";
}

const ROW =
  "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm outline-none hover:bg-sidebar-accent/60 focus-visible:ring-2 focus-visible:ring-sidebar-ring aria-[current=page]:bg-sidebar-accent";

export function StudiosList() {
  const shell = useShell();
  const { list, loaded, view } = useStudios();
  const open = view === undefined ? undefined : loaded[view.studio];
  if (open !== undefined && view !== undefined)
    return (
      <div className="flex h-full min-h-0 flex-col">
        <div className="flex shrink-0 items-center gap-1 px-2 pt-2 pb-2">
          <Hint
            label="All studios"
            render={
              <button
                type="button"
                aria-label="All studios"
                onClick={closeStudio}
                className="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring [&_svg]:size-4"
              />
            }
          >
            <ChevronLeftIcon />
          </Hint>
          <StudioBadge name={open.info.name} className="size-7 text-xs" />
          <span className="flex min-w-0 flex-col px-1">
            <span className="truncate text-sm font-semibold">
              {open.info.name}
            </span>
            <span className="truncate text-xs text-muted-foreground">
              v{open.info.version}
            </span>
          </span>
        </div>
        <nav
          aria-label={`${open.info.name} screens`}
          className="min-h-0 flex-1 overflow-y-auto px-2"
        >
          <ul className="flex flex-col gap-px">
            {open.added.screens.map((screen) => (
              <li key={screen.id}>
                <button
                  type="button"
                  aria-current={screen.id === view.screen ? "page" : undefined}
                  onClick={() =>
                    openStudio({
                      studio: view.studio,
                      screen: screen.id,
                      params: {},
                    })
                  }
                  className={ROW}
                >
                  <MonitorIcon className="size-4 shrink-0 text-muted-foreground" />
                  <span className="truncate">{screen.title}</span>
                </button>
              </li>
            ))}
          </ul>
        </nav>
        <div className="m-2 flex items-center gap-2 rounded-lg bg-sidebar-accent/60 px-3 py-2 text-xs">
          <span
            className={cn(
              "size-2 shrink-0 rounded-full",
              open.info.running ? "bg-success" : "bg-muted-foreground/50",
            )}
          />
          <span className="flex min-w-0 flex-col">
            <span className="font-medium">
              {open.info.running ? "Its agent is listening" : "Asleep"}
            </span>
            <span className="truncate text-muted-foreground">
              {open.info.running
                ? "Ask in the chat beside it"
                : "Wakes when you use it"}
            </span>
          </span>
        </div>
      </div>
    );
  const studios = studiosWithScreens(list);
  const groups: [string, StudioInfo[]][] = [
    ["Awake", studios.filter((item) => studioState(item) === "awake")],
    ["Asleep", studios.filter((item) => studioState(item) === "asleep")],
    ["Off", studios.filter((item) => studioState(item) === "off")],
  ];
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-2 px-3.5">
        <h2 className="flex-1 text-sm font-semibold">Studios</h2>
        <Hint
          label="Add a studio"
          render={
            <button
              type="button"
              aria-label="Add a studio"
              onClick={() => shell.openPreferences("studios")}
              className="grid size-7 place-items-center rounded-md text-muted-foreground outline-none hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring [&_svg]:size-4"
            />
          }
        >
          <PlusIcon />
        </Hint>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {studios.length === 0 ? (
          <p className="px-2 py-6 text-center text-xs text-muted-foreground">
            No studios yet.
          </p>
        ) : (
          groups.map(([title, items]) =>
            items.length === 0 ? null : (
              <Group key={title} title={title}>
                {items.map((studio) => {
                  const screen = loaded[studio.id]?.added.screens[0];
                  const problem = studio.error ?? loaded[studio.id]?.error;
                  const state = studioState(studio);
                  return (
                    <li key={studio.id}>
                      <button
                        type="button"
                        disabled={screensToCome(studio, loaded[studio.id])}
                        onClick={() =>
                          screen === undefined
                            ? shell.openPreferences("studios")
                            : openStudio({
                                studio: studio.id,
                                screen: screen.id,
                                params: {},
                              })
                        }
                        className={cn(ROW, "items-start")}
                      >
                        <span className="mt-0.5 flex">
                          <StatusIcon
                            status={state === "off" ? "stopped" : state}
                          />
                        </span>
                        <span className="flex min-w-0 flex-col">
                          <span className="truncate">{studio.name}</span>
                          <span
                            className={cn(
                              "truncate text-xs",
                              problem === undefined
                                ? "text-muted-foreground"
                                : "text-destructive",
                            )}
                          >
                            {problem ?? studio.description}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </Group>
            ),
          )
        )}
      </div>
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="pb-3">
      <h3 className="px-2 pb-1 text-xs text-muted-foreground">{title}</h3>
      <ul className="flex flex-col gap-px">{children}</ul>
    </section>
  );
}
