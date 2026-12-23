// A file's text, read-only, with a button that copies it.
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
} from "@workstation/ui";

export const FileText = ({ name, text }: { name: string; text: string }) => (
  <CodeBlock size="sm" aria-label={name}>
    <CodeBlockActions>
      <CodeBlockCopyButton value={text} aria-label={`Copy ${name}`} />
    </CodeBlockActions>
    <CodeBlockContent wrap className="max-h-80 text-xs">
      {text}
    </CodeBlockContent>
  </CodeBlock>
);
