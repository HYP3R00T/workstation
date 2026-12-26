// The services connected on pi, as a section of a page: Preferences › Connections for every project, a project's page
// for that one. Its button opens the rest.
import { Button, Section } from "@workstation/ui";
import { PlusIcon } from "lucide-react";
import { useState } from "react";
import { ConnectDialog } from "./ConnectDialog.tsx";
import type { ForProject } from "./connections.ts";
import { ServiceRows } from "./ServiceRows.tsx";

export function ServicesSection({
  project,
  onChanged,
}: {
  project?: ForProject;
  onChanged: () => void;
}) {
  const [connecting, setConnecting] = useState(false);
  /** Read again after the dialog, which has a list of its own. */
  const [round, setRound] = useState(0);
  return (
    <Section
      title="Services"
      info="The services' own servers. Agents can only read there unless you allow more."
      actions={
        <Button
          size="sm"
          variant="secondary"
          onClick={() => setConnecting(true)}
        >
          <PlusIcon />
          Connect
        </Button>
      }
    >
      <ServiceRows
        key={round}
        project={project?.id}
        connected
        onChanged={onChanged}
      />
      {connecting ? (
        <ConnectDialog
          project={project}
          onClose={() => {
            setConnecting(false);
            setRound(round + 1);
          }}
          onChanged={onChanged}
        />
      ) : null}
    </Section>
  );
}
