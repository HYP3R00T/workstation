// The studios, as a gallery: each one a card with its cover, what it is for, and whether it is awake. A studio that is
// on opens full-bleed; one that is off turns on in Preferences, where new ones are found.
import { Button, cn, PageHeader, StatusIcon } from "@workstation/ui";
import { DownloadIcon, LayoutGridIcon, SettingsIcon } from "lucide-react";
import { useEffect } from "react";
import { useShell } from "@/state/shell.ts";
import {
  openStudio,
  refreshStudios,
  screensToCome,
  studiosWithScreens,
  useStudios,
} from "./runtime.ts";
import { studioCover as cover } from "./StudiosList.tsx";

export function StudiosGallery() {
  const shell = useShell();
  const { list, loaded } = useStudios();
  useEffect(() => void refreshStudios(), []);
  const studios = studiosWithScreens(list);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader
        trail={["Studios"]}
        actions={
          <Button
            variant="ghost"
            size="sm"
            onClick={() => shell.openPreferences("studios")}
          >
            <SettingsIcon />
            Manage
          </Button>
        }
      />
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-2 pb-5">
        {list === undefined ? (
          <p className="text-sm text-muted-foreground">Reading…</p>
        ) : (
          <ul className="grid w-full grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {studios.length === 0 ? (
              <li className="flex flex-col items-center justify-center gap-2 rounded-xl bg-card p-6 text-center sm:col-span-2">
                <LayoutGridIcon className="size-5 text-muted-foreground" />
                <span className="text-sm font-medium">No studios yet</span>
                <span className="max-w-sm text-xs text-muted-foreground">
                  A studio is a project with its own screens and its own agent:
                  a vlog editor, a reading room, a paper lab.
                </span>
              </li>
            ) : null}
            {studios.map((studio) => {
              const screen = loaded[studio.id]?.added.screens[0];
              // Core may run a studio whose screens then fail in this window: say so on the card.
              const problem = studio.error ?? loaded[studio.id]?.error;
              const awake = studio.enabled && studio.running;
              const state = !studio.enabled
                ? "off"
                : awake
                  ? "awake"
                  : "asleep";
              const coming = screensToCome(studio, loaded[studio.id]);
              const open = () =>
                studio.enabled && screen !== undefined
                  ? openStudio({
                      studio: studio.id,
                      screen: screen.id,
                      params: {},
                    })
                  : shell.openPreferences("studios");
              return (
                <li key={studio.id}>
                  <button
                    type="button"
                    onClick={open}
                    disabled={coming}
                    className="group flex size-full flex-col overflow-hidden rounded-xl bg-card text-left outline-none transition-[box-shadow,transform] hover:-translate-y-px hover:shadow-lg focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <div
                      aria-hidden
                      className="relative grid h-36 w-full place-items-center text-4xl font-semibold text-white/85"
                      style={{ background: cover(studio.name) }}
                    >
                      {studio.name.slice(0, 1)}
                      <span className="absolute top-2.5 left-2.5 flex items-center gap-1.5 rounded-md bg-black/45 px-2 py-0.5 text-[11px] font-normal text-white backdrop-blur-sm">
                        <StatusIcon
                          status={state === "off" ? "stopped" : state}
                          dot
                        />
                        {state}
                      </span>
                    </div>
                    <div className="flex flex-1 flex-col gap-1.5 p-4">
                      <h2 className="truncate text-sm font-medium">
                        {studio.name}
                      </h2>
                      <p
                        className={cn(
                          "line-clamp-2 text-xs",
                          problem === undefined
                            ? "text-muted-foreground"
                            : "text-destructive",
                        )}
                      >
                        {problem ?? studio.description}
                      </p>
                      <p className="mt-auto truncate pt-2 text-xs text-muted-foreground/80">
                        v{studio.version} ·{" "}
                        {!studio.enabled
                          ? "off, turn it on in Preferences"
                          : screen === undefined
                            ? problem === undefined
                              ? coming
                                ? "loading its screens…"
                                : "no screens built"
                              : "its screens did not load"
                            : (studio.folder.split("/").at(-1) ?? studio.id)}
                      </p>
                    </div>
                  </button>
                </li>
              );
            })}
            <li className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border p-6 text-center">
              <DownloadIcon className="size-5 text-muted-foreground" />
              <span className="text-sm font-medium">
                Add from a folder or a repo
              </span>
              <span className="text-xs text-muted-foreground">
                Workstation reads its manifest and shows what it asks for before
                anything runs.
              </span>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => shell.openPreferences("studios")}
              >
                Choose…
              </Button>
            </li>
          </ul>
        )}
      </div>
    </div>
  );
}
