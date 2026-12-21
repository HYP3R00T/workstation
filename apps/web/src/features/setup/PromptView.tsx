// What an agent receives, assembled live: every part of its system prompt in the order the model gets it, each with
// its token count, where it comes from behind an info button, and its file to open. Core builds it with the same
// functions a turn uses (POST /api/prompt-preview), with the page's unsaved edits applied, so a change on the left of
// a settings page shows here as it is typed.
import type {
  PromptPreview,
  PromptPreviewRequest,
} from "@workstation/protocol";
import { IconButton, InfoTip } from "@workstation/ui";
import { FolderOpenIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { call } from "@/lib/api.ts";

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
  const key = JSON.stringify({ target, draft, refresh });
  useEffect(() => {
    const body = JSON.parse(key) as PromptPreviewRequest;
    let gone = false;
    const timer = setTimeout(() => {
      void fetch("/api/prompt-preview", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ target: body.target, draft: body.draft }),
      })
        .then(async (response) =>
          response.ok
            ? ((await response.json()) as PromptPreview)
            : Promise.reject(new Error()),
        )
        .then((next) => {
          if (gone) return;
          setPreview(next);
          setProblem(undefined);
        })
        .catch(() => {
          if (!gone) setProblem("Core could not build the prompt.");
        });
    }, 300);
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
          The whole system prompt, in order, as the next answer gets it. Edits
          on the left show here before they are saved.
        </InfoTip>
        <div className="flex-1" />
        {preview === undefined ? null : (
          <span className="text-xs text-muted-foreground tabular-nums">
            ~{count(preview.tokens)} tokens
          </span>
        )}
      </div>
      {problem === undefined ? null : (
        <p role="alert" className="text-xs text-destructive">
          {problem}
        </p>
      )}
      {preview?.segments.map((segment, index) => (
        <section
          // Two parts can share a level (a profile and its role); their place keeps them apart.
          // biome-ignore lint/suspicious/noArrayIndexKey: the order is the prompt's
          key={`${segment.level}-${index}`}
          aria-label={segment.label}
          className="grid min-w-0 gap-1 rounded-xl bg-card px-4 pt-2.5 pb-3"
        >
          <div className="flex h-6 items-center gap-1">
            <h4 className="min-w-0 flex-1 truncate text-xs font-medium">
              {segment.label}
            </h4>
            <span className="text-xs text-muted-foreground tabular-nums">
              {count(segment.tokens)}
            </span>
            <InfoTip label={`Where ${segment.label} comes from`} side="left">
              {SOURCE[segment.source] ?? segment.source}
            </InfoTip>
            {segment.path === undefined ? null : (
              <IconButton
                label={`Open ${segment.path.split("/").at(-1) ?? "file"}'s folder`}
                className="size-6"
                onClick={() => void open(segment.path as string)}
              >
                <FolderOpenIcon />
              </IconButton>
            )}
          </div>
          <pre className="min-w-0 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap text-muted-foreground">
            {segment.text}
          </pre>
        </section>
      ))}
      {preview === undefined ? null : (
        <>
          <section
            aria-label="Tools"
            className="grid min-w-0 gap-1 rounded-xl bg-card px-4 pt-2.5 pb-3"
          >
            <div className="flex h-6 items-center gap-1">
              <h4 className="flex-1 text-xs font-medium">Tools</h4>
              <span className="text-xs text-muted-foreground tabular-nums">
                {on.length}/{preview.tools.length}
              </span>
              <InfoTip label="About the tools" side="left">
                The tools switched on, and the switch that decided each: its own
                default, the profile, the machine, the project or the
                conversation.
              </InfoTip>
            </div>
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
          </section>
          <section
            aria-label="A message"
            className="grid min-w-0 gap-1 rounded-xl bg-muted/40 px-4 pt-2.5 pb-3"
          >
            <div className="flex h-6 items-center gap-1">
              <h4 className="flex-1 text-xs font-medium">A message</h4>
              <InfoTip label="About a message" side="left">
                How one of your messages reaches it, in its envelope.
              </InfoTip>
            </div>
            <pre className="min-w-0 font-mono text-xs break-words whitespace-pre-wrap text-muted-foreground">
              {preview.message}
            </pre>
          </section>
        </>
      )}
    </div>
  );
}
