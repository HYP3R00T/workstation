// What the owner sees while Core has no fence: why agents run unprotected, and what to do about it.
import type { AboutInfo } from "@workstation/protocol";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
} from "@workstation/ui";
import { useFetched } from "@/lib/use-fetched.ts";

export type NoFence = NonNullable<AboutInfo["unfenced"]>;

/** Undefined while the fence holds. `again` reads it anew, as after a restart of Core. */
export const useUnfenced = (again?: unknown): NoFence | undefined =>
  useFetched<AboutInfo>("/api/about", 0, again).value?.unfenced;

export function UnfencedHelp({ help }: { help: NoFence }) {
  const commands = [...(help.commands ?? []), "workstation restart"].join("\n");
  return (
    <div className="flex flex-col gap-2">
      <p>
        {help.title}, so agents can read and change everything you can, and
        answer their own cards. {help.text}
      </p>
      {help.commands === undefined ? <p>Then restart Workstation:</p> : null}
      <CodeBlock size="sm" aria-label="Commands">
        <CodeBlockActions>
          <CodeBlockCopyButton value={commands} aria-label="Copy commands" />
        </CodeBlockActions>
        <CodeBlockContent wrap className="text-xs">
          {commands}
        </CodeBlockContent>
      </CodeBlock>
    </div>
  );
}
