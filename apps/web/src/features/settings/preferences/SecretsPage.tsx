// Preferences, Secrets: values agents use by name without seeing them. A value goes in and never comes back out: the
// page shows names and dates, and lets the owner add, replace, rename and delete. Agents get them as environment
// variables in bash, and Core masks any value that shows up in a tool's result. The machine's secrets are for every
// project; a project's own (SecretsList with a project, on its page) are for its conversations and win on a shared
// name. This page lists which projects have their own.

import type { Workspace } from "@workstation/protocol";
import { Section } from "@workstation/ui";
import { useState } from "react";
import {
  ProjectSecrets,
  SecretsList,
} from "@/components/settings/SecretsList.tsx";

export function SecretsPage({
  workspace,
}: {
  workspace: Workspace | undefined;
}) {
  const [machine, setMachine] = useState<string[]>([]);
  return (
    <div className="flex flex-col gap-10">
      <Section
        foldId="secrets-list"
        title="Secrets"
        info={
          <>
            Tokens and keys your agents use by name, such as{" "}
            <code className="font-mono text-xs">$GITHUB_TOKEN</code> in a
            command. Core keeps them encrypted and never shows a value again;
            tool results show a value that slips out as{" "}
            <code className="font-mono text-xs">[secret NAME]</code>. A
            command's output is masked once it finishes, not while it streams.
          </>
        }
      >
        <h4 className="text-sm font-medium">
          On this machine{" "}
          <span className="font-normal text-muted-foreground">
            Every project can use these
          </span>
        </h4>
        <SecretsList onNames={setMachine} />
      </Section>
      <ProjectSecrets workspace={workspace} machine={machine} />
    </div>
  );
}
