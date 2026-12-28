// One of the owner's own widgets: a file an agent wrote (apps/widgets/own.ts in Core), with what is wrong with it and the ask
// for its command above its page.
import type { OwnWidget } from "@workstation/protocol";
import type { StudioWidgetProps } from "@workstation/studio-api";
import { Button } from "@workstation/ui";
import { useState } from "react";
import { readable } from "@/features/apps/studios/frame-paths.ts";
import { call } from "@/lib/api.ts";
import { useWidgetData, useWidgetState, widgetPath } from "./surfaces.ts";
import { WidgetPage } from "./WidgetPage.tsx";

export function OwnWidgetView({
  id,
  projectId,
}: { id: string } & StudioWidgetProps) {
  const info = useWidgetState()?.own.find((item) => item.id === id);
  const data = useWidgetData(id);
  if (info === undefined) return null;
  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      {info.problem === undefined ? null : (
        <p className="text-xs break-words text-destructive">{info.problem}</p>
      )}
      <AllowWidget info={info} />
      <WidgetPage
        id={id}
        title={info.title}
        page={widgetPath(id, "/page")}
        version={info.version}
        data={data}
        projectId={projectId}
        address={readable}
        onAnswer={(value) => call("POST", widgetPath(id, "/answer"), { value })}
      />
    </div>
  );
}

/** Asks for the person's yes to the command that makes a widget's data, and with `undo` takes one back too. */
export function AllowWidget({
  info: { id, refresh },
  undo = false,
}: {
  info: OwnWidget;
  undo?: boolean;
}) {
  const [problem, setProblem] = useState<string>();
  const on = refresh?.state === "on";
  if (refresh === undefined || (on && !undo)) return null;
  return (
    <div className="flex flex-col gap-1.5 rounded-md bg-muted/60 p-2 text-xs">
      <span className="text-muted-foreground">
        {refresh.state === "changed" ? "Changed. Runs" : "Runs"} every{" "}
        {refresh.minutes} min
      </span>
      <code className="font-mono break-all">{refresh.command}</code>
      <Button
        size="xs"
        variant={on ? "ghost" : "default"}
        className="self-start"
        onClick={() =>
          void call("PUT", widgetPath(id, "/refresh"), {
            on: !on,
            hash: refresh.hash,
          }).then(setProblem)
        }
      >
        {on ? "Don't allow" : "Allow"}
      </Button>
      {problem === undefined ? null : (
        <span className="text-destructive">{problem}</span>
      )}
    </div>
  );
}
