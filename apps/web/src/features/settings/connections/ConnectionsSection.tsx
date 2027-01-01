// The MCP servers Claude Code brings, as sections of a page: Preferences › MCPs for this computer, all there are, those of
// plugins apart; and a project's page for that project, with only what is connected.

import {
  Button,
  ErrorLine,
  IconButton,
  Section,
  Spinner,
} from "@workstation/ui";
import { PlusIcon, RefreshCwIcon } from "lucide-react";
import { useState } from "react";
import { OnlyOn } from "@/components/settings/OnlyOn.tsx";
import { ConnectDialog } from "./ConnectDialog.tsx";
import { ConnectionRows } from "./ConnectionRows.tsx";
import {
  type ForProject,
  fromPlugin,
  isConnected,
  useConnections,
} from "./connections.ts";

export function ConnectionsSection({ project }: { project?: ForProject }) {
  const here = useConnections(project?.id);
  const [connecting, setConnecting] = useState(false);
  const [asking, setAsking] = useState(false);
  const { value } = here;
  const all = value?.connections;
  const first = all?.filter(
    project === undefined ? (item) => !fromPlugin(item) : isConnected,
  );
  // By plugin, as the Plugins page has them.
  const plugins =
    project === undefined
      ? (all ?? [])
          .filter(fromPlugin)
          .sort((a, b) => a.from.localeCompare(b.from))
      : [];
  return (
    <>
      <Section
        title="Claude Code"
        badge={<OnlyOn program="claude-code" />}
        info={
          project === undefined
            ? "Servers you added to Claude Code, and the connectors of your Claude account. One for a single project is on that project's page, with a sign-in of its own."
            : `What Claude Code brings in ${project.name}. A sign-in for this project alone is separate from every other.`
        }
        actions={
          <>
            <IconButton
              label="Look again"
              disabled={asking || here.looking}
              onClick={() => {
                setAsking(true);
                void here.again().finally(() => setAsking(false));
              }}
            >
              {asking || here.looking ? <Spinner /> : <RefreshCwIcon />}
            </IconButton>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setConnecting(true)}
            >
              <PlusIcon />
              Connect
            </Button>
          </>
        }
      >
        <ErrorLine>
          {here.failed ? "Core could not ask Claude Code." : here.problem}
        </ErrorLine>
        {first === undefined || (first.length === 0 && here.looking) ? (
          here.failed ? null : (
            <Spinner />
          )
        ) : first.length === 0 ? (
          <p className="text-sm text-muted-foreground">None yet.</p>
        ) : (
          <ConnectionRows
            items={first}
            here={here}
            project={project}
            whole={project === undefined}
          />
        )}
      </Section>
      {plugins.length === 0 ? null : (
        <Section
          title="From plugins"
          badge={<OnlyOn program="claude-code" />}
          info="On and off with their plugin. One works once you are signed in to it."
        >
          <ConnectionRows items={plugins} here={here} project={project} whole />
        </Section>
      )}
      {connecting ? (
        <ConnectDialog
          project={project}
          // The page itself lists those that wait for a sign-in.
          {...(project === undefined ? {} : { here })}
          onClose={() => {
            setConnecting(false);
            here.reload();
          }}
          onChanged={here.reload}
        />
      ) : null}
    </>
  );
}
