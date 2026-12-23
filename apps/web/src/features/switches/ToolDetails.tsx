// What a tool's row opens to: the description the model gets, the JSON schema of its arguments and, where the code can
// be read, the code.
import type {
  AllowedTool,
  MadeTool,
  ToolInfo,
  ToolSourceFile,
} from "@workstation/protocol";
import {
  Button,
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  ErrorLine,
  Hint,
  IconButton,
} from "@workstation/ui";
import { CodeIcon, XIcon } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { AbilityCardRows } from "@/components/AbilityCard.tsx";
import { request } from "@/lib/api.ts";

export function ToolDetails({
  tool,
  onChanged,
}: {
  tool: ToolInfo;
  /** Called after a yes to a tool's file. */
  onChanged?: () => void;
}) {
  return (
    <>
      {tool.made === undefined ? null : (
        <Allow made={tool.made} name={tool.name} onChanged={onChanged} />
      )}
      <Detail title="What it does">
        <p className="text-xs leading-relaxed">{tool.description}</p>
        <AbilityCardRows card={tool.card} />
      </Detail>
      <Detail title="Arguments (JSON schema)">
        <Code
          name={`${tool.name} schema`}
          text={JSON.stringify(tool.parameters ?? {}, null, 2)}
        />
      </Detail>
      {tool.origin === undefined ? null : <Source tool={tool} />}
    </>
  );
}

/** A tool from a file, or a server's: the file, and the yes to it as it stands here. */
function Allow({
  made,
  name,
  onChanged,
}: {
  made: MadeTool;
  name: string;
  onChanged: (() => void) | undefined;
}) {
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [signIn, setSignIn] = useState<string>();
  // They come back from the sign-in page.
  useEffect(() => {
    if (signIn === undefined || onChanged === undefined) return;
    window.addEventListener("focus", onChanged);
    return () => window.removeEventListener("focus", onChanged);
  }, [signIn, onChanged]);
  const allow = async (on: boolean) => {
    setBusy(true);
    const answer = await request<AllowedTool>("PUT", "/api/tools/allow", {
      key: made.key,
      hash: made.hash,
      on,
    });
    setBusy(false);
    setError(answer.ok ? undefined : answer.problem);
    setSignIn(answer.ok ? answer.value.signIn : undefined);
    onChanged?.();
  };
  return (
    <Detail title="File">
      <p className="truncate text-xs text-muted-foreground">{made.path}</p>
      <Code name={`${name} file`} text={made.text} />
      {made.note === undefined ? null : (
        <p className="text-xs leading-relaxed">{made.note}</p>
      )}
      <ErrorLine>{made.problem ?? error}</ErrorLine>
      {made.problem !== undefined ? null : made.state === "on" ? (
        <Button
          variant="ghost"
          size="sm"
          className="self-start"
          disabled={busy}
          onClick={() => void allow(false)}
        >
          Don't allow
        </Button>
      ) : signIn !== undefined ? (
        <Button
          size="sm"
          className="self-start"
          nativeButton={false}
          render={
            <a href={signIn} target="_blank" rel="noreferrer noopener">
              Sign in
            </a>
          }
        />
      ) : (
        <Button
          size="sm"
          className="self-start"
          disabled={busy}
          onClick={() => void allow(true)}
        >
          Allow
        </Button>
      )}
    </Detail>
  );
}

function Detail({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <h3 className="text-xs font-semibold text-foreground/80">{title}</h3>
      {children}
    </div>
  );
}

function Code({ name, text }: { name: string; text: string }) {
  return (
    <CodeBlock size="sm" aria-label={name}>
      <CodeBlockActions>
        <CodeBlockCopyButton value={text} aria-label={`Copy ${name}`} />
      </CodeBlockActions>
      <CodeBlockContent wrap className="max-h-80 text-xs">
        {text}
      </CodeBlockContent>
    </CodeBlock>
  );
}

/** Where the code is; its text is read when asked for, read-only. */
function Source({ tool }: { tool: ToolInfo }) {
  const [file, setFile] = useState<ToolSourceFile>();
  const [error, setError] = useState<string>();
  const { source, file: path } = tool.origin ?? {};
  const show = async () => {
    if (file !== undefined) return setFile(undefined);
    const answer = await request<ToolSourceFile>(
      "GET",
      `/api/tools/source?name=${encodeURIComponent(tool.name)}`,
    );
    if (answer.ok) setFile(answer.value);
    setError(answer.ok ? undefined : answer.problem);
  };
  return (
    <Detail title="Code">
      <div className="flex items-center gap-2 text-xs">
        <Hint
          label={path}
          whenCut
          render={<span className="min-w-0 flex-1 truncate" />}
        >
          {source}
          {path === undefined ? "" : ` · ${path}`}
        </Hint>
        {path === undefined ? null : (
          <IconButton
            label={file === undefined ? "Show the code" : "Hide the code"}
            onClick={() => void show()}
          >
            {file === undefined ? <CodeIcon /> : <XIcon />}
          </IconButton>
        )}
      </div>
      <ErrorLine>{error}</ErrorLine>
      {file === undefined ? null : (
        <Code name={`${tool.name} code`} text={file.text} />
      )}
    </Detail>
  );
}
