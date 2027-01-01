// Claude Code's hooks: those in the owner's settings, and those of plugins. Only listed: Claude Code makes and changes them.

import type { ClaudeHook } from "@workstation/protocol";
import {
  Badge,
  ErrorLine,
  Hint,
  IconButton,
  ListRow,
  Section,
} from "@workstation/ui";
import { PuzzleIcon, RefreshCwIcon, WebhookIcon } from "lucide-react";
import { OnlyOn } from "@/components/settings/OnlyOn.tsx";
import { isOnHere } from "@/features/settings/connections/connections.ts";
import { PlacePath } from "@/features/settings/connections/PlacePath.tsx";
import {
  partsOf,
  usePlugins,
} from "@/features/settings/connections/plugins.ts";

export function ClaudeHooks() {
  const { value, problem, reload } = usePlugins();
  const plugins = (value?.plugins ?? []).filter(
    ({ hooks }) => Object.keys(hooks).length > 0,
  );
  return (
    <div className="flex flex-col gap-10 py-2">
      <ErrorLine className="px-2">{problem}</ErrorLine>
      <Section
        title="Your Claude Code"
        badge={
          <>
            <PlacePath path="~/.claude/settings.json" />
            <OnlyOn program="claude-code" />
          </>
        }
        info="Ask Claude Code to make or change one. It is listed here, and runs in your conversations here too."
        actions={
          <IconButton label="Look again" onClick={reload}>
            <RefreshCwIcon />
          </IconButton>
        }
      >
        {value?.hooks.length === 0 ? <None /> : null}
        <div className="flex flex-col">
          {value?.hooks.map((hook, at) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: two may be the same, and their order is the file's
            <Row key={at} hook={hook} />
          ))}
        </div>
      </Section>
      <Section
        title="From plugins"
        badge={<OnlyOn program="claude-code" />}
        info="On and off with their plugin."
      >
        {value !== undefined && plugins.length === 0 ? <None /> : null}
        <div className="flex flex-col">
          {plugins.map((item) => (
            <ListRow
              key={item.id}
              icon={<PuzzleIcon />}
              title={item.label}
              muted={!isOnHere(item)}
              trailing={
                <span className="truncate text-xs text-muted-foreground">
                  {partsOf(item)
                    .kinds.find(({ title }) => title === "Hooks")
                    ?.names.join(", ")}
                </span>
              }
            />
          ))}
        </div>
      </Section>
    </div>
  );
}

const None = () => (
  <p className="px-2 text-xs text-muted-foreground">None yet.</p>
);

function Row({ hook }: { hook: ClaudeHook }) {
  return (
    <ListRow
      icon={<WebhookIcon />}
      title={hook.event}
      meta={hook.matcher}
      label={`${hook.event}: what it runs`}
      muted={!hook.here}
      status={
        hook.here ? undefined : (
          <Hint
            label="Workstation does not run this kind at this moment. Claude Code in a terminal does."
            render={<Badge variant="secondary" />}
          >
            Terminal only
          </Hint>
        )
      }
    >
      <code className="font-mono text-xs break-all">{hook.runs}</code>
    </ListRow>
  );
}
