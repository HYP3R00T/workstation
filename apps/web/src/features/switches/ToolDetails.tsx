// What a tool's row opens to: the description the model gets, the JSON schema of its arguments and, where the code can
// be read, the code.
import type { ToolInfo, ToolSourceFile } from "@workstation/protocol";
import { ErrorLine, Hint, IconButton } from "@workstation/ui";
import { CodeIcon, XIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { AbilityCardRows } from "@/components/AbilityCard.tsx";
import { request } from "@/lib/api.ts";
import { FileText } from "./FileText.tsx";
import { MadeFile } from "./MadeFile.tsx";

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
        <Detail title="File">
          <MadeFile made={tool.made} name={tool.name} onChanged={onChanged} />
        </Detail>
      )}
      <Detail title="What it does">
        <p className="text-xs leading-relaxed">{tool.description}</p>
        <AbilityCardRows card={tool.card} />
      </Detail>
      <Detail title="Arguments (JSON schema)">
        <FileText
          name={`${tool.name} schema`}
          text={JSON.stringify(tool.parameters ?? {}, null, 2)}
        />
      </Detail>
      {tool.origin === undefined ? null : <Source tool={tool} />}
    </>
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
        <FileText name={`${tool.name} code`} text={file.text} />
      )}
    </Detail>
  );
}
