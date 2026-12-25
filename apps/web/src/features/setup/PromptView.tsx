// What an agent receives, assembled live: every part of its system prompt in the order the model gets it, each with
// its token count, where it comes from behind an info button, and its file to open. Core builds it with the same
// functions a turn uses (POST /api/prompt-preview), with the page's unsaved edits applied, so a change on the left of
// a settings page shows here as it is typed. Each part is a box that opens and closes.
import type {
  PromptPreview,
  PromptPreviewRequest,
} from "@workstation/protocol";
import { ErrorLine, IconButton, InfoTip } from "@workstation/ui";
import { FolderOpenIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { call, request } from "@/lib/api.ts";
import { PromptBox } from "./PromptBox.tsx";
import { PromptText } from "./PromptText.tsx";

const SOURCE: Record<string, string> = {
  code: "Workstation's own text, the same for everyone.",
  live: "Worked out by Core before each answer.",
};

function count(tokens: number): string {
  return tokens >= 1000 ? `${(tokens / 1000).toFixed(1)}k` : String(tokens);
}

export function PromptView({
  name,
  target,
  draft,
  refresh,
}: {
  /** Who receives it, for the heading. */
  name: string;
  target: PromptPreviewRequest["target"];
  /** Unsaved edits, applied to the preview only. */
  draft?: PromptPreviewRequest["draft"];
  /** Changes whenever something saved might change the prompt, such as a tool switch. */
  refresh?: unknown;
}) {
  const [preview, setPreview] = useState<PromptPreview>();
  const [problem, setProblem] = useState<string>();
  /** Whether it was asked for: the first time at once, and then once typing pauses. */
  const asked = useRef(false);
  const key = JSON.stringify({ target, draft, refresh });
  useEffect(() => {
    const body = JSON.parse(key) as PromptPreviewRequest;
    let gone = false;
    const timer = setTimeout(
      () => {
        asked.current = true;
        void request<PromptPreview>("POST", "/api/prompt-preview", {
          target: body.target,
          draft: body.draft,
        }).then((answer) => {
          if (gone) return;
          if (answer.ok) setPreview(answer.value);
          setProblem(
            answer.ok ? undefined : "Core could not build the prompt.",
          );
        });
      },
      asked.current ? 300 : 0,
    );
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [key]);
  const open = async (path: string) => {
    setProblem(
      await call("POST", "/api/open-in", {
        kind: "editor",
        folder: path.slice(0, path.lastIndexOf("/")),
      }),
    );
  };
  const on = preview?.tools.filter((tool) => tool.enabled) ?? [];
  return (
    <div className="grid min-w-0 gap-3 lg:sticky lg:top-0 lg:max-h-[calc(100dvh-7rem)] lg:overflow-y-auto">
      <div className="flex h-7 items-center gap-1">
        <h3 className="text-sm font-medium">What {name} receives</h3>
        <InfoTip label="About this prompt">
          The whole system prompt, in order, as the next answer gets it.
          {draft === undefined
            ? null
            : " Edits on the left show here before they are saved."}
        </InfoTip>
        <div className="flex-1" />
        {preview === undefined ? null : (
          <span className="text-xs text-muted-foreground tabular-nums">
            ~{count(preview.tokens)} tokens
          </span>
        )}
      </div>
      <ErrorLine>{problem}</ErrorLine>
      {preview?.segments.map((segment, index) => (
        <PromptBox
          // Two parts can share a level (a profile and its role); their place keeps them apart.
          // biome-ignore lint/suspicious/noArrayIndexKey: the order is the prompt's
          key={`${segment.level}-${index}`}
          id={`${segment.level}:${segment.label}`}
          title={segment.label}
          count={count(segment.tokens)}
          about={`Where ${segment.label} comes from`}
          info={SOURCE[segment.source] ?? segment.source}
          text={segment.text}
          actions={
            segment.path === undefined ? null : (
              <IconButton
                label={`Open ${segment.path.split("/").at(-1) ?? "file"}'s folder`}
                onClick={() => void open(segment.path as string)}
              >
                <FolderOpenIcon />
              </IconButton>
            )
          }
        />
      ))}
      {preview === undefined ? null : (
        <>
          <PromptBox
            id="tools"
            title="Tools"
            count={`${on.length}/${preview.tools.length}`}
            about="About the tools"
            info="The tools switched on, and the switch that decided each: its own default, the profile, the machine, the project or the conversation."
          >
            <ul className="grid gap-0.5 font-mono text-xs text-muted-foreground">
              {on.map((tool) => (
                <li key={tool.name} className="flex gap-2">
                  <span className="min-w-0 flex-1 truncate text-foreground/80">
                    {tool.name}
                  </span>
                  <span>
                    {tool.source === "tool" ? "default" : tool.source}
                  </span>
                </li>
              ))}
            </ul>
          </PromptBox>
          <PromptBox
            id="message"
            title="A message"
            about="About a message"
            info="How one of your messages reaches it, in its envelope."
          >
            {/* Always as it is sent: the envelope is what there is to see. */}
            <PromptText raw text={preview.message} />
          </PromptBox>
        </>
      )}
    </div>
  );
}
