// The task a worker was handed, as the first line of its conversation: collapsed to its first line, open to Markdown.
import { ListChecksIcon } from "lucide-react";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace.tsx";
import { Markdown } from "./Markdown.tsx";

/** The task a worker was handed: collapsed to its first line, open to Markdown. */
export function TaskCard({ text }: { text: string }) {
  const first = text.replace(/^[#>*\-\s]+/, "").split("\n", 1)[0] ?? "";
  return (
    <Trace>
      <TraceCollapsible>
        <TraceCollapsibleTrigger>
          <TraceLine className="text-xs">
            <TraceIcon>
              <ListChecksIcon className="size-3.5" />
            </TraceIcon>
            <TraceTitle className="truncate font-normal text-muted-foreground">
              {first}
            </TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent className="ml-0 border-l-0 pl-6 text-sm">
          <Markdown text={text} />
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  );
}
