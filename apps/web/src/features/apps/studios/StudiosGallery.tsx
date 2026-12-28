// The studios, as a gallery: each one a card with its cover, what it is for, whether it is awake, and its switch. A
// studio that is on opens full-bleed. One that asks for something new is switched on in Preferences, which shows what.
import type { StudioInfo } from "@workstation/protocol";
import {
  Button,
  cn,
  ErrorLine,
  PageHeader,
  StatusIcon,
  Switch,
} from "@workstation/ui";
import { DownloadIcon, LayoutGridIcon, SettingsIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { ConfirmDialog, type ConfirmSpec } from "@/components/dialogs.tsx";
import { ahead } from "@/lib/read-ahead.ts";
import { useShell } from "@/state/window/shell.ts";
import {
  openStudio,
  refreshStudios,
  screensToCome,
  studioState,
  studiosWithScreens,
  switchStudio,
  useStudios,
  waitsForYes,
} from "./runtime.ts";
import { prepareFrame } from "./spare-frame.ts";

/** A cover from the studio's name: two hues of the same seed, so each studio keeps its own. */
function cover(name: string): string {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) % 360;
  return `linear-gradient(135deg, oklch(0.55 0.13 ${hash}), oklch(0.32 0.09 ${(hash + 60) % 360}))`;
}

export function StudiosGallery() {
  const shell = useShell();
  const { list, loaded } = useStudios();
  useEffect(() => void refreshStudios(), []);
  useEffect(prepareFrame, []);
  const studios = studiosWithScreens(list);
  const [problem, setProblem] = useState<string>();
  const [asking, setAsking] = useState<ConfirmSpec>();
  /** The studios being switched, and to what. */
  const [turning, setTurning] = useState<Readonly<Record<string, boolean>>>({});
  const turn = async ({ id, name }: StudioInfo, on: boolean) => {
    setProblem(undefined);
    setTurning((now) => ({ ...now, [id]: on }));
    const failed = await switchStudio(id, on);
    setTurning(({ [id]: _done, ...rest }) => rest);
    if (failed !== undefined) setProblem(`${name}: ${failed}`);
  };
  const flip = (studio: StudioInfo, on: boolean) => {
    if (on && waitsForYes(studio)) return shell.openPreferences("studios");
    const busy = studio.jobs?.find((job) => job.endedAt === undefined);
    if (on || busy === undefined) return void turn(studio, on);
    setAsking({
      title: `Turn off ${studio.name}?`,
      description: `It is still working on "${busy.label}", which stops.`,
      confirm: "Turn off",
      run: async () => {
        await turn(studio, false);
        return undefined;
      },
    });
  };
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
      <ConfirmDialog spec={asking} onClose={() => setAsking(undefined)} />
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-2 pb-5">
        <ErrorLine className="pb-3 text-sm">{problem}</ErrorLine>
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
              const wrong = studio.error ?? loaded[studio.id]?.error;
              const state = studioState(studio);
              const to = turning[studio.id];
              const coming = screensToCome(studio, loaded[studio.id]);
              const open = () =>
                !studio.enabled
                  ? flip(studio, true)
                  : screen !== undefined
                    ? openStudio({
                        studio: studio.id,
                        screen: screen.id,
                        params: {},
                      })
                    : shell.openPreferences("studios");
              return (
                <li key={studio.id} className="relative">
                  <button
                    type="button"
                    onClick={open}
                    {...ahead(prepareFrame)}
                    disabled={coming || to !== undefined}
                    className="group flex size-full flex-col overflow-hidden rounded-xl bg-card text-left outline-none transition-[box-shadow,transform] hover:-translate-y-px hover:shadow-lg focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <div
                      aria-hidden
                      className="relative grid h-36 w-full place-items-center text-4xl font-semibold text-white/85"
                      style={{ background: cover(studio.name) }}
                    >
                      {studio.name.slice(0, 1)}
                      <span className="absolute top-2.5 left-2.5 flex items-center gap-1.5 rounded-md bg-black/60 px-2 py-0.5 text-[11px] font-normal text-white">
                        <StatusIcon
                          status={state === "off" ? "stopped" : state}
                          dot
                        />
                        {to === undefined
                          ? state
                          : to
                            ? "starting"
                            : "shutting down"}
                      </span>
                    </div>
                    <div className="flex flex-1 flex-col gap-1.5 p-4">
                      <h2 className="truncate pr-12 text-sm font-medium">
                        {studio.name}
                      </h2>
                      <p
                        className={cn(
                          "line-clamp-2 text-xs",
                          wrong === undefined
                            ? "text-muted-foreground"
                            : "text-destructive",
                        )}
                      >
                        {wrong ?? studio.description}
                      </p>
                      <p className="mt-auto truncate pt-2 text-xs text-muted-foreground/80">
                        v{studio.version} ·{" "}
                        {!studio.enabled
                          ? waitsForYes(studio)
                            ? "off, asks for your yes"
                            : "off"
                          : screen === undefined
                            ? wrong === undefined
                              ? coming
                                ? "loading its screens…"
                                : "no screens built"
                              : "its screens did not load"
                            : (studio.folder.split("/").at(-1) ?? studio.id)}
                      </p>
                    </div>
                  </button>
                  <Switch
                    aria-label={`${studio.name} on`}
                    checked={to ?? studio.enabled}
                    disabled={to !== undefined}
                    onCheckedChange={(on) => flip(studio, on)}
                    className="absolute top-40 right-4"
                  />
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
