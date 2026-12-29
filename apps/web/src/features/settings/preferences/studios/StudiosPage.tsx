// Preferences › Studios & widgets: the studios Core found, each with its switch, what it is, and why it is not running if
// it is not; the widgets; the folders studios are looked for in; and how long an unused one keeps its process. A studio's code can use the owner's files, so
// switching one on says so. The design note is docs/develop/studios.md.
import {
  STARTS_PROGRAMS,
  STUDIO_PARTS,
  type StudioInfo,
} from "@workstation/protocol";
import { settingDefinition } from "@workstation/protocol/settings";
import {
  Button,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  ErrorLine,
  IconButton,
  Section,
  SettingsGroup,
  Switch,
} from "@workstation/ui";
import {
  FolderInputIcon,
  KeyRoundIcon,
  LayoutGridIcon,
  LinkIcon,
  RefreshCwIcon,
  SquareArrowOutUpRightIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { AbilityCardRows } from "@/components/AbilityCard.tsx";
import { AppFolders } from "@/components/AppFolders.tsx";
import { PlaceLine } from "@/components/OpenIn.tsx";
import { SettingRow } from "@/components/settings/SettingRow.tsx";
import {
  openStudio,
  refreshStudios,
  useStudios,
  waitsForYes,
} from "@/features/apps/studios/runtime.ts";
import { call } from "@/lib/api.ts";
import { AddOnDialog } from "./AddOnDialog.tsx";
import { StudioData } from "./StudioData.tsx";
import { WidgetsSection } from "./WidgetsSection.tsx";

export function StudiosPage() {
  const { list, loaded } = useStudios();
  const [problem, setProblem] = useState<string>();
  const [adding, setAdding] = useState(false);
  const memory = [
    "studios.keepLoaded",
    "studios.restMinutes",
    "studios.memory",
  ].flatMap((key) => settingDefinition(key) ?? []);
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
  // Where studios were kept before is worth a row only while it has some.
  const places = list.places.filter(
    ({ folder, studios }) =>
      studios > 0 || folder === list.home || list.folders.includes(folder),
  );
  const add = (
    <IconButton label="Add from a link" onClick={() => setAdding(true)}>
      <LinkIcon />
    </IconButton>
  );
  return (
    <div className="flex flex-col gap-10 py-2">
      <ErrorLine className="text-sm">{problem}</ErrorLine>
      {list.unreadable.map(({ folder, error }) => (
        <ErrorLine key={folder} className="text-sm">
          {`${folder}: ${error}`}
        </ErrorLine>
      ))}
      {adding ? <AddOnDialog onClose={() => setAdding(false)} /> : null}
      {list.studios.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <LayoutGridIcon />
            </EmptyMedia>
            <EmptyTitle>No studios found</EmptyTitle>
            <EmptyDescription>{`Put a studio folder in ${list.home}, or add a folder that holds studios below.`}</EmptyDescription>
          </EmptyHeader>
          {add}
        </Empty>
      ) : (
        <Section
          title="Studios"
          info="A studio adds to Workstation. It uses its own code and data, and what is listed under it: switching it on is your yes to that, and asking for more needs a new one. Its hooks and schedules wait for a yes of their own."
          count={`${list.studios.filter((studio) => studio.enabled).length}/${list.studios.length}`}
          countLabel="studios, and how many are on"
          actions={add}
        >
          <SettingsGroup>
            {list.studios.map((studio) => (
              <StudioRow
                key={studio.id}
                studio={studio}
                screenError={loaded[studio.id]?.error}
                firstScreen={loaded[studio.id]?.added.screens[0]?.id}
                onSwitch={(enabled) =>
                  void run("PUT", `/api/studios/${studio.id}`, {
                    enabled,
                    // What it asks for is beside the switch.
                    ...(enabled && studio.asks !== undefined
                      ? { agreed: studio.asks.mark }
                      : {}),
                    ...(enabled && studio.move !== undefined
                      ? { moveTo: studio.move.to }
                      : {}),
                  })
                }
                onReload={() =>
                  void run("POST", `/api/studios/${studio.id}/reload`)
                }
              />
            ))}
          </SettingsGroup>
          {list.doubles.map(({ folder, name, used }) => (
            <p key={folder} className="px-1 text-xs text-muted-foreground">
              {`${name} is also in ${folder}, which is not used: the one in ${used} comes first. Remove that one to use this one.`}
            </p>
          ))}
        </Section>
      )}
      <WidgetsSection />
      <Section
        title="Folders"
        info={`Where Workstation looks for studios. A folder may be a studio itself, or have studio folders right in it: nothing deeper is found. ${list.home} is always looked in.`}
      >
        <AppFolders
          folders={places.map(({ folder, studios, exists }) => ({
            path: folder,
            exists,
            fixed: !list.folders.includes(folder),
            ...(studios > 0
              ? { count: studios }
              : exists
                ? { badges: ["No studios"] }
                : {}),
          }))}
          countLabel="studios found"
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
      </Section>
      <Section title="Memory">
        <SettingsGroup>
          {memory.map((setting) => (
            <SettingRow key={setting.key} setting={setting} />
          ))}
        </SettingsGroup>
      </Section>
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
        {studio.asks === undefined ? null : (
          <ul
            aria-label={`What ${studio.name} asks for`}
            className="my-1 flex flex-col gap-1 text-xs"
          >
            {studio.asks.words.map((words) => (
              <li key={words} className="flex items-start gap-1.5">
                <KeyRoundIcon className="mt-0.5 size-3 shrink-0 text-muted-foreground" />
                {words}
              </li>
            ))}
          </ul>
        )}
        {studio.move === undefined ? null : (
          <p className="my-1 flex items-start gap-1.5 text-xs">
            <FolderInputIcon className="mt-0.5 size-3 shrink-0 text-muted-foreground" />
            {`Its agents will work in ${studio.move.to} and may change everything there, instead of ${studio.move.from.join(", ")}.${studio.move.starts ? ` ${STARTS_PROGRAMS}` : ""}`}
          </p>
        )}
        {studio.from === undefined ? null : (
          <span className="text-xs break-all text-muted-foreground">
            {studio.from}
          </span>
        )}
        <PlaceLine path={studio.folder} folder />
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
        {studio.enabled && waitsForYes(studio) ? (
          <Button size="sm" onClick={() => onSwitch(true)}>
            Allow
          </Button>
        ) : null}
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
