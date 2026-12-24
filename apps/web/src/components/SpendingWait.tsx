// Work that waits at a spending limit: which limit, and the owner's word to go on. In the Inbox, and above the message box
// of a conversation that waits.
import type { SpendingWait as Wait } from "@workstation/protocol";
import { Button, ErrorLine } from "@workstation/ui";
import { PlayIcon } from "lucide-react";
import { useState } from "react";
import { call } from "@/lib/api.ts";

const when = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
});

export function SpendingWait({ wait }: { wait: Wait }) {
  const [problem, setProblem] = useState<string>();
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
      <p className="min-w-0 flex-1 basis-64">
        {wait.text}
        {wait.until === undefined ? null : (
          <span className="text-muted-foreground">
            {" "}
            Goes on {when.format(wait.until)}.
          </span>
        )}
      </p>
      <Button
        size="sm"
        onClick={() =>
          void call("POST", "/api/spending/go-on", { id: wait.id }).then(
            setProblem,
          )
        }
      >
        <PlayIcon />
        Go on now
      </Button>
      <ErrorLine className="basis-full">{problem}</ErrorLine>
    </div>
  );
}
