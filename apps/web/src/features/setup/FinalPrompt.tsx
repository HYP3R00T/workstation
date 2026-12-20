// "System prompt": the system prompt a conversation was last sent, section by section in the order the model got them,
// and the tools it was offered then. Read-only; it is what Durable stored, so every layer can be traced.
import type { FinalPrompt as FinalPromptBody } from "@workstation/protocol";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  IconButton,
  ToggleGroup,
  ToggleGroupItem,
} from "@workstation/ui";
import {
  CheckIcon,
  Code2Icon,
  CopyIcon,
  EyeIcon,
  ScrollTextIcon,
  XIcon,
} from "lucide-react";
import { useState } from "react";
import { Markdown } from "@/features/chat/Markdown.tsx";

const SECTION_LABELS: Record<string, string> = {
  workstation: "Identity & Role",
  coordinator: "Coordinator",
  machine: "Machine instructions",
  project: "Project",
  conversation: "Conversation",
  folder: "Folder instructions",
  skills: "Skills",
  agents: "Agents",
  instructions: "Instructions",
};

function labelFor(key: string): string {
  return (
    SECTION_LABELS[key] ??
    key.replace(/[-_]/g, " ").replace(/\b\w/g, (char) => char.toUpperCase())
  );
}

function CopyTextButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <IconButton
      label={copied ? "Copied" : "Copy section"}
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        });
      }}
    >
      {copied ? (
        <CheckIcon className="size-3.5" />
      ) : (
        <CopyIcon className="size-3.5" />
      )}
    </IconButton>
  );
}

function stripOuterTag(text: string): string {
  return text.replace(
    /^\s*<([a-zA-Z0-9_-]+)>\s*\n([\s\S]*?)\n\s*<\/\1>\s*$/,
    "$2",
  );
}

export function FinalPromptButton({ id }: { id: number }) {
  const [prompt, setPrompt] = useState<FinalPromptBody>();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string>();
  const [view, setView] = useState<"preview" | "source">("preview");
  const show = async () => {
    setOpen(true);
    setError(undefined);
    const response = await fetch(`/api/conversations/${id}/prompt`).catch(
      () => undefined,
    );
    if (response?.ok) setPrompt((await response.json()) as FinalPromptBody);
    else setError("Core could not read the prompt.");
  };
  const chars =
    prompt?.sections.reduce((sum, item) => sum + item.text.length, 0) ?? 0;
  return (
    <>
      <IconButton label="System prompt" side="left" onClick={() => void show()}>
        <ScrollTextIcon />
      </IconButton>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          showCloseButton={false}
          className="flex max-h-[85vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl"
        >
          <DialogHeader className="flex shrink-0 flex-col gap-2.5 border-b border-border/80 px-5 pt-4 pb-3">
            <div className="flex items-center justify-between gap-3">
              <DialogTitle>System prompt</DialogTitle>
              <div className="flex shrink-0 items-center gap-1.5">
                <ToggleGroup
                  variant="segmented"
                  aria-label="Prompt view"
                  value={[view]}
                  onValueChange={(next) => {
                    if (next[0] !== undefined) setView(next[0]);
                  }}
                  className="shrink-0"
                >
                  {[
                    {
                      value: "preview",
                      label: "Preview",
                      icon: <EyeIcon className="size-3.5" />,
                    },
                    {
                      value: "source",
                      label: "Source",
                      icon: <Code2Icon className="size-3.5" />,
                    },
                  ].map((option) => (
                    <ToggleGroupItem key={option.value} value={option.value}>
                      {option.icon}
                      {option.label}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
                <DialogClose
                  render={<IconButton className="size-7" label="Close" />}
                >
                  <XIcon className="size-4" />
                </DialogClose>
              </div>
            </div>
            <DialogDescription className="sr-only">
              System prompt and tools sent to the model on the last turn.
            </DialogDescription>
            {prompt === undefined ? null : (
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground tabular-nums">
                <span className="rounded-md border border-border/80 bg-muted/40 px-2 py-0.5">
                  ~{Math.ceil(chars / 4).toLocaleString()} tokens
                </span>
                <span className="rounded-md border border-border/80 bg-muted/40 px-2 py-0.5">
                  {prompt.tools.length}{" "}
                  {prompt.tools.length === 1 ? "tool" : "tools"}
                </span>
                <span className="rounded-md border border-border/80 bg-muted/40 px-2 py-0.5">
                  {prompt.sections.length}{" "}
                  {prompt.sections.length === 1 ? "section" : "sections"}
                </span>
              </div>
            )}
          </DialogHeader>
          {error === undefined ? null : (
            <p className="px-5 pt-3 text-xs text-destructive">{error}</p>
          )}
          {prompt !== undefined && prompt.sections.length === 0 ? (
            <p className="px-5 py-4 text-sm text-muted-foreground">
              Nothing was sent yet: the prompt is built with the first answer.
            </p>
          ) : null}
          <div className="min-h-0 min-w-0 flex-1 overflow-y-auto px-5 py-4">
            <div className="flex min-w-0 flex-col gap-3">
              {prompt?.sections.map((section) => (
                <section
                  key={section.key}
                  aria-label={labelFor(section.key)}
                  className="min-w-0 rounded-lg border border-border/80 bg-card/40 p-3"
                >
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <h3 className="text-xs font-medium text-foreground">
                      {labelFor(section.key)}
                    </h3>
                    <CopyTextButton text={section.text} />
                  </div>
                  {view === "preview" ? (
                    <div className="min-w-0 text-sm leading-relaxed break-words text-foreground/90">
                      <Markdown text={stripOuterTag(section.text)} />
                    </div>
                  ) : (
                    <pre className="min-w-0 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap text-muted-foreground">
                      {section.text}
                    </pre>
                  )}
                </section>
              ))}
              {prompt === undefined || prompt.tools.length === 0 ? null : (
                <section
                  aria-label="Tools"
                  className="min-w-0 rounded-lg border border-border/80 bg-card/40 p-3"
                >
                  <h3 className="mb-1.5 text-xs font-medium text-foreground">
                    Tools ({prompt.tools.length})
                  </h3>
                  <p className="font-mono text-xs leading-relaxed break-words text-muted-foreground">
                    {prompt.tools.join(", ")}
                  </p>
                </section>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
