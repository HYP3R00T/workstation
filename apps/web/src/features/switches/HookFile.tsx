// A hook's file as it is now, which switching it on agrees to.
import type { HookInfo } from "@workstation/protocol";
import { CodeBlock, CodeBlockContent } from "@workstation/ui";

export const HookFile = ({ hook }: { hook: HookInfo }) => (
  <CodeBlock size="sm" aria-label={`${hook.name} file`}>
    <CodeBlockContent wrap className="max-h-80 text-xs">
      {hook.text}
    </CodeBlockContent>
  </CodeBlock>
);
