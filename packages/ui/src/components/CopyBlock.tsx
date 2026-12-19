// A read-only block of text, such as a prompt or a file, with a copy button that shows on hover.
import { cn } from "cn";
import { CopyIcon } from "lucide-react";
import { Hint } from "./Hint.tsx";
import { IconButton } from "./IconButton.tsx";

/** A read-only block of text with a copy icon. */
export function CopyBlock({
  text,
  label,
  className,
}: {
  text: string;
  label: string;
  className?: string;
}) {
  return (
    <div className={cn("group/read relative", className)}>
      <Hint
        label={label}
        render={
          <pre className="max-h-80 overflow-auto rounded-md bg-muted/50 p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap" />
        }
      >
        {text}
      </Hint>
      <div className="absolute top-1 right-1 opacity-0 transition-opacity group-hover/read:opacity-100 focus-within:opacity-100">
        <CopyButton text={text} label={`Copy ${label}`} />
      </div>
    </div>
  );
}

function CopyButton({ text, label }: { text: string; label: string }) {
  return (
    <IconButton
      label={label}
      onClick={() => void navigator.clipboard?.writeText(text)}
    >
      <CopyIcon />
    </IconButton>
  );
}
