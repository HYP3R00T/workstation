// A text an agent is sent, shown rendered as Markdown or as the plain characters it gets.
import { cn } from "@workstation/ui";
import { Markdown } from "@/components/Markdown.tsx";

/** Without a tag that only wraps the whole text. */
const inside = (text: string) =>
  text.replace(/^\s*<([a-zA-Z0-9_-]+)>\s*\n([\s\S]*?)\n\s*<\/\1>\s*$/, "$2");

export function PromptText({
  text,
  raw,
  className,
}: {
  text: string;
  raw: boolean;
  className?: string;
}) {
  return raw ? (
    <pre
      className={cn(
        "min-w-0 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap text-muted-foreground",
        className,
      )}
    >
      {text}
    </pre>
  ) : (
    <div
      className={cn(
        "min-w-0 break-words text-foreground/90 [&>.prose-chat]:text-[13px]! [&>.prose-chat]:leading-relaxed!",
        className,
      )}
    >
      <Markdown text={inside(text)} />
    </div>
  );
}
