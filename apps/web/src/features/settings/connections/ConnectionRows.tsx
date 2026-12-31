// Rows for what Claude Code brings: each connection with its state, the level it is at and its sign-in, and each plugin.
// The connections are the same in the panel beside a conversation, on Preferences' page and on a project's.
import type { ClaudePlugin, Connection } from "@workstation/protocol";
import {
  Button,
  Hint,
  ListRow,
  Spinner,
  StatusDot,
  type StatusTone,
  Switch,
} from "@workstation/ui";
import { LaptopIcon, PuzzleIcon } from "lucide-react";
import { useState } from "react";
import { ConfirmDialog, type ConfirmSpec } from "@/components/dialogs.tsx";
import { ProjectIcon } from "@/components/ProjectIcon.tsx";
import {
  type ConnectionsHere,
  type ForProject,
  fromPlugin,
  isOnHere,
} from "./connections.ts";
import { ShowMore } from "./ShowMore.tsx";

const STATE: Record<Connection["state"], { tone: StatusTone; words: string }> =
  {
    ready: { tone: "success", words: "Ready" },
    starting: { tone: "info", words: "Still starting" },
    "sign-in": { tone: "warning", words: "Needs your sign-in" },
    failed: { tone: "danger", words: "Did not start" },
  };

export const countTools = (count: number) =>
  `${count} ${count === 1 ? "tool" : "tools"}`;

export function ConnectionRows({
  items,
  here,
  project,
  whole = false,
}: {
  items: readonly Connection[];
  here: ConnectionsHere;
  project: ForProject | undefined;
  /** All of them at once, however many, each with the plugin that brought it. */
  whole?: boolean;
}) {
  const [confirm, setConfirm] = useState<ConfirmSpec>();
  return (
    <div className="flex flex-col">
      <ShowMore items={items} whole={whole}>
        {(shown) =>
          shown.map((item) => (
            <ConnectionRow
              key={item.name}
              named={whole && fromPlugin(item)}
              item={item}
              here={here}
              project={project}
              onRemove={() =>
                setConfirm({
                  title: `Remove ${item.label}?`,
                  description:
                    item.level === "project"
                      ? `${project?.name ?? "The project"} loses it, and its sign-in.`
                      : "Every project loses it, and so does Claude Code in your terminal.",
                  confirm: "Remove",
                  run: () => here.remove(item.name),
                })
              }
            />
          ))
        }
      </ShowMore>
      <ConfirmDialog spec={confirm} onClose={() => setConfirm(undefined)} />
    </div>
  );
}

function ConnectionRow({
  item,
  named,
  here,
  project,
  onRemove,
}: {
  item: Connection;
  named: boolean;
  here: ConnectionsHere;
  project: ForProject | undefined;
  onRemove: () => void;
}) {
  const on = isOnHere(item);
  const { tone, words } = STATE[item.state];
  const replaced =
    item.replacedBy === undefined
      ? undefined
      : `${project?.name ?? "The project"} has its own, used here in place of this one.`;
  const refused = here.refused?.name === item.name ? here.refused : undefined;
  return (
    <>
      <ListRow
        icon={
          <Hint label={on ? words : "Off here"} render={<span />}>
            <StatusDot tone={on ? tone : "quiet"} />
            <span className="sr-only">{on ? words : "Off here"}</span>
          </Hint>
        }
        title={item.label}
        {...(named ? { meta: item.from.replace(/ plugin$/, "") } : {})}
        label={`${item.label} details`}
        muted={!on}
        actions={
          item.state === "sign-in" ? (
            <SignIn name={item.name} here={here} />
          ) : undefined
        }
        trailing={
          <>
            {replaced === undefined && item.tools.length === 0 ? null : (
              <span className="shrink-0 text-xs text-muted-foreground">
                {replaced === undefined
                  ? countTools(item.tools.length)
                  : "Replaced here"}
              </span>
            )}
            <LevelMark level={item.level} project={project} />
          </>
        }
      >
        <div className="flex flex-col gap-2 text-xs text-muted-foreground">
          <div className="flex min-h-7 items-center gap-2">
            <span className="min-w-0 flex-1">
              {replaced ??
                (item.from === "Claude account" && project !== undefined
                  ? "From your Claude account: the same sign-in in every project."
                  : `From ${item.from.replace(/ plugin$/, "")}${fromPlugin(item) ? ", a plugin: on and off with it" : ""}.`)}
            </span>
            {item.removable &&
            // Taken away where it was added.
            (item.level === "project" || project === undefined) ? (
              <Button size="sm" variant="ghost" onClick={onRemove}>
                Remove
              </Button>
            ) : null}
            {fromPlugin(item) ? null : (
              <Switch
                size="sm"
                aria-label={`${item.label} ${project === undefined ? "on this computer" : `in ${project.name}`}`}
                checked={on}
                onCheckedChange={(next) => void here.turn(item, next)}
              />
            )}
          </div>
          {item.problem === undefined ? null : (
            <p className="break-words text-destructive">{item.problem}</p>
          )}
          {item.tools.length === 0 ? null : (
            <p className="max-h-40 overflow-y-auto break-words font-mono">
              {item.tools.join(", ")}
            </p>
          )}
        </div>
      </ListRow>
      {refused === undefined ? null : (
        <p role="alert" className="pb-2 pl-14 text-xs text-destructive">
          {refused.why}
        </p>
      )}
    </>
  );
}

/** Whether every project has it, or this one alone. */
export function LevelMark({
  level,
  project,
}: {
  level: Connection["level"];
  project: ForProject | undefined;
}) {
  const label =
    level === "computer"
      ? "This computer: every project"
      : `Only ${project?.name ?? "this project"}`;
  return (
    <Hint
      label={label}
      render={
        <span className="flex shrink-0 text-muted-foreground [&>svg]:size-3.5" />
      }
    >
      {level === "project" && project !== undefined ? (
        <ProjectIcon
          icon={project.icon}
          color={project.color}
          project={project.id}
        />
      ) : (
        <LaptopIcon aria-hidden="true" />
      )}
      <span className="sr-only">{label}</span>
    </Hint>
  );
}

/** Asks Core for the page to sign in on, then opens it. The button stays, to open it again. */
export function SignIn({
  name,
  here,
}: {
  name: string;
  here: ConnectionsHere;
}) {
  const mine = here.signing?.name === name ? here.signing : undefined;
  if (mine?.url !== undefined)
    return (
      <Button
        size="xs"
        nativeButton={false}
        render={
          <a href={mine.url} target="_blank" rel="noreferrer noopener">
            Open the page
          </a>
        }
      />
    );
  return (
    <Button
      size="xs"
      variant="secondary"
      disabled={here.signing !== undefined && here.signing.url === undefined}
      onClick={() => void here.signIn(name)}
    >
      {mine === undefined ? null : <Spinner className="size-3" />}
      Sign in
    </Button>
  );
}

export function PluginRows({
  items,
  here,
  project,
}: {
  items: readonly ClaudePlugin[];
  here: ConnectionsHere;
  project: ForProject | undefined;
}) {
  return (
    <div className="flex flex-col">
      <ShowMore items={items}>
        {(shown) =>
          shown.map((item) => (
            <ListRow
              key={item.id}
              icon={<PuzzleIcon />}
              title={item.label}
              hint={item.from === "" ? undefined : `From ${item.from}`}
              muted={!isOnHere(item)}
              switchProps={{
                checked: isOnHere(item),
                label: `${item.label} ${project === undefined ? "on this computer" : `in ${project.name}`}`,
                onChange: (on) => void here.turn(item, on),
              }}
            />
          ))
        }
      </ShowMore>
    </div>
  );
}
