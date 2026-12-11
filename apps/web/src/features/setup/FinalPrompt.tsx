// "Final prompt": the system prompt a conversation was last sent, section by section in the order the model got them,
// and the tools it was offered then. Read-only; it is what Durable stored, so every layer can be traced.
import type { FinalPrompt as FinalPromptBody } from "@workstation/protocol";
import { ScrollTextIcon } from "lucide-react";
import { useState } from "react";
import { ControlButton } from "@/components/ControlButton.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { ScrollArea } from "@/components/ui/scroll-area.tsx";

export function FinalPromptButton({ id }: { id: number }) {
  const [prompt, setPrompt] = useState<FinalPromptBody>();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string>();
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
      <ControlButton
        label="Final prompt"
        side="left"
        onClick={() => void show()}
      >
        <ScrollTextIcon />
      </ControlButton>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Final prompt</DialogTitle>
            <DialogDescription>
              The system prompt this conversation was last sent, part by part in
              the order the model got them
              {prompt === undefined
                ? "."
                : `: about ${Math.ceil(chars / 4).toLocaleString()} tokens, with ${prompt.tools.length} tools.`}
            </DialogDescription>
          </DialogHeader>
          {error === undefined ? null : (
            <p className="text-xs text-destructive">{error}</p>
          )}
          {prompt !== undefined && prompt.sections.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nothing was sent yet: the prompt is built with the first answer.
            </p>
          ) : null}
          <ScrollArea className="max-h-[65vh]">
            <div className="flex flex-col gap-3 pr-3">
              {prompt?.sections.map((section) => (
                <section key={section.key} aria-label={section.key}>
                  <h3 className="pb-1 font-mono text-xs text-muted-foreground">
                    {section.key}
                  </h3>
                  <pre className="rounded-md bg-muted/60 p-2 font-mono text-xs leading-relaxed whitespace-pre-wrap">
                    {section.text}
                  </pre>
                </section>
              ))}
              {prompt === undefined || prompt.tools.length === 0 ? null : (
                <section aria-label="Tools">
                  <h3 className="pb-1 font-mono text-xs text-muted-foreground">
                    tools
                  </h3>
                  <p className="font-mono text-xs">{prompt.tools.join(", ")}</p>
                </section>
              )}
            </div>
          </ScrollArea>
        </DialogContent>
      </Dialog>
    </>
  );
}
