// The plugins there are, as a section of a page: Preferences › Plugins for this computer, a project's page for that
// project. Each is switched whole and opens to what is in it.
import {
  Button,
  ErrorLine,
  IconButton,
  ListRow,
  Section,
} from "@workstation/ui";
import { PlusIcon, PuzzleIcon, RefreshCwIcon } from "lucide-react";
import { useState } from "react";
import { ConnectDialog } from "./ConnectDialog.tsx";
import { type ForProject, isOnHere } from "./connections.ts";
import { PlacePath } from "./PlacePath.tsx";
import { partsOf, usePlugins } from "./plugins.ts";

export function PluginsSection({ project }: { project?: ForProject }) {
  const { value, problem, reload, turn } = usePlugins(project?.id);
  const [installing, setInstalling] = useState(false);
  const plugins = value?.plugins;
  // A project without any has nothing to say about them.
  if (project !== undefined && (plugins ?? []).length === 0) return null;
  return (
    <Section
      title="Plugins"
      {...(project === undefined
        ? {
            badge: <PlacePath path="~/.claude/plugins" />,
            info: "A bundle from someone else: skills, agents, MCPs and hooks in one. Claude Code installs them, and pi uses the same ones, without their hooks. The switch is for all of it.",
            actions: (
              <>
                <IconButton label="Look again" onClick={reload}>
                  <RefreshCwIcon />
                </IconButton>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setInstalling(true)}
                >
                  <PlusIcon />
                  Install
                </Button>
              </>
            ),
          }
        : {})}
    >
      <ErrorLine>{problem}</ErrorLine>
      {plugins?.length === 0 ? (
        <p className="px-2 text-xs text-muted-foreground">None yet.</p>
      ) : null}
      <div className="flex flex-col">
        {plugins?.map((item) => {
          const { kinds, words } = partsOf(item);
          return (
            <ListRow
              key={item.id}
              icon={<PuzzleIcon />}
              title={item.label}
              hint={item.from === "" ? undefined : `From ${item.from}`}
              label={`${item.label}: what is in it`}
              muted={!isOnHere(item)}
              trailing={
                <span className="shrink-0 truncate text-xs text-muted-foreground max-sm:hidden">
                  {words}
                </span>
              }
              switchProps={{
                checked: isOnHere(item),
                label: `${item.label} ${project === undefined ? "on this computer" : `in ${project.name}`}`,
                onChange: (on) => void turn(item, on),
              }}
            >
              <dl className="flex flex-col gap-3 text-sm">
                {kinds.map(({ title, names }) => (
                  <div key={title} className="flex flex-col gap-1">
                    <dt className="text-xs text-muted-foreground">{title}</dt>
                    {names.map((name) => (
                      <dd key={name}>{name}</dd>
                    ))}
                  </div>
                ))}
              </dl>
            </ListRow>
          );
        })}
      </div>
      {installing ? (
        <ConnectDialog
          project={undefined}
          plugin
          onClose={() => {
            setInstalling(false);
            reload();
          }}
          onChanged={reload}
        />
      ) : null}
    </Section>
  );
}
