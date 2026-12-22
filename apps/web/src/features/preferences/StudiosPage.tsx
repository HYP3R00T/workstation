// Preferences, Studios: the studios Core found, each with its switch, what it is, and why it is not running if it is
// not; and the folders Core looks in besides its own. A studio's code runs as the owner, unsandboxed, so
// switching one on says so. The design note is docs/designs/studios.md.
import { STUDIO_PARTS, type StudioInfo } from "@workstation/protocol";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  ErrorLine,
  Hint,
  IconButton,
  Section,
  SettingsGroup,
  Switch,
} from "@workstation/ui";
import {
  LayoutGridIcon,
  RefreshCwIcon,
  SquareArrowOutUpRightIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { AbilityCardRows } from "@/components/AbilityCard.tsx";
import { AppFolders } from "@/components/AppFolders.tsx";
import {
  openStudio,
  refreshStudios,
  useStudios,
} from "@/features/studios/runtime.ts";
import { call } from "@/lib/api.ts";
import { StudioData } from "./StudioData.tsx";
import { StudioSettings } from "./StudioSettings.tsx";

export function StudiosPage() {
  const { list, loaded } = useStudios();
  const [problem, setProblem] = useState<string>();
  useEffect(() => void refreshStudios(), []);
  const run = async (method: string, path: string, body?: unknown) => {
    setProblem(undefined);
    const failed = await call(method, path, body);
    if (failed !== undefined) setProblem(failed);
    await refreshStudios();
    return failed;
  };
  if (list === undefined)
    return <p className="text-sm text-muted-foreground">Reading…</p>;
  return (
    <div className="flex flex-col gap-6">
      <p className="text-sm text-muted-foreground">
        A studio is a folder that adds to Workstation. Its code runs as you,
        with no sandbox: switch on only studios whose code you trust. Its hooks
        and schedules wait for your yes, each on its own page.
      </p>
      <ErrorLine className="text-sm">{problem}</ErrorLine>
      {list.unreadable.map(({ folder, error }) => (
        <ErrorLine key={folder} className="text-sm">
          {`${folder}: ${error}`}
        </ErrorLine>
      ))}
      {list.studios.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <LayoutGridIcon />
            </EmptyMedia>
            <EmptyTitle>No studios found</EmptyTitle>
            <EmptyDescription>{`Put a studio folder in ${list.home}, or add a folder that holds studios below.`}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <SettingsGroup>
          {list.studios.map((studio) => (
            <StudioRow
              key={studio.id}
              studio={studio}
              screenError={loaded[studio.id]?.error}
              firstScreen={loaded[studio.id]?.screens[0]?.id}
              onSwitch={(enabled) =>
                void run("PUT", `/api/studios/${studio.id}`, { enabled })
              }
              onReload={() =>
                void run("POST", `/api/studios/${studio.id}/reload`)
              }
            />
          ))}
        </SettingsGroup>
      )}
      {list.studios
        .filter(
          (studio) => studio.enabled && (studio.settings?.length ?? 0) > 0,
        )
        .map((studio) => (
          <Section key={studio.id} title={studio.name}>
            <StudioSettings
              studio={studio}
              onSet={(settings) =>
                void run("PUT", `/api/studios/${studio.id}/settings`, {
                  settings,
                })
              }
            />
          </Section>
        ))}
      <section aria-label="Studio folders" className="flex flex-col gap-2">
        <h3 className="text-sm font-medium">Folders with studios</h3>
        <p className="text-xs text-muted-foreground">
          Core always looks in {list.home}. A folder here may be a studio
          itself, or hold studio folders.
        </p>
        <AppFolders
          folders={list.folders}
          onAdd={(paths) =>
            run("PUT", "/api/studio-folders", {
              folders: [...list.folders, ...paths],
            })
          }
          onRemove={(path) =>
            void run("PUT", "/api/studio-folders", {
              folders: list.folders.filter((item) => item !== path),
            })
          }
        />
      </section>
    </div>
  );
}

function StudioRow({
  studio,
  screenError,
  firstScreen,
  onSwitch,
  onReload,
}: {
  studio: StudioInfo;
  screenError: string | undefined;
  firstScreen: string | undefined;
  onSwitch: (enabled: boolean) => void;
  onReload: () => void;
}) {
  const error = studio.error ?? screenError;
  return (
    <div className="flex items-start gap-3 px-4 py-3 text-sm">
      <LayoutGridIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex items-baseline gap-2">
          <span className="font-medium">{studio.name}</span>
          <span className="text-xs text-muted-foreground tabular-nums">
            {studio.version}
          </span>
        </div>
        {studio.description === "" ? null : (
          <span className="text-muted-foreground">{studio.description}</span>
        )}
        <AbilityCardRows card={studio.card} />
        {studio.parts.length === 0 ? null : (
          <span className="text-xs text-muted-foreground">
            {studio.parts.map((part) => STUDIO_PARTS[part]).join(" · ")}
          </span>
        )}
        <Hint
          label={studio.folder}
          whenCut
          render={
            <span className="truncate font-mono text-xs text-muted-foreground" />
          }
        >
          {studio.folder}
        </Hint>
        {error === undefined ? null : (
          <span role="alert" className="text-xs text-destructive">
            {error}
          </span>
        )}
        {studio.missing === undefined ? null : (
          <span role="alert" className="text-xs text-destructive">
            {`Not installed: ${studio.missing.join(", ")}`}
          </span>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {studio.enabled && firstScreen !== undefined ? (
          <IconButton
            label={`Open ${studio.name}`}
            onClick={() =>
              openStudio({ studio: studio.id, screen: firstScreen, params: {} })
            }
          >
            <SquareArrowOutUpRightIcon />
          </IconButton>
        ) : null}
        {studio.enabled ? (
          <IconButton label={`Reload ${studio.name}`} onClick={onReload}>
            <RefreshCwIcon />
          </IconButton>
        ) : null}
        <StudioData studio={studio} />
        <Switch
          aria-label={`${studio.name} on`}
          checked={studio.enabled}
          onCheckedChange={(checked) => onSwitch(checked)}
        />
      </div>
    </div>
  );
}
