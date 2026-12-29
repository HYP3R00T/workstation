// A studio's own card for a call of one of its tools, in the chat. If it cannot be drawn, the usual line is.

import type { ReactNode } from "react";
import { studioCard, useStudios } from "@/features/apps/studios/runtime.ts";
import { StudioFrame } from "@/features/apps/studios/StudioFrame.tsx";
import type { ToolStep } from "./ToolSteps.tsx";

function argsOf(step: ToolStep): Record<string, unknown> {
  try {
    const parsed = JSON.parse(step.arguments?.text ?? "{}") as unknown;
    return parsed !== null && typeof parsed === "object"
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export function StudioToolCard({
  step,
  fallback,
}: {
  step: ToolStep;
  fallback: ReactNode;
}) {
  const { loaded } = useStudios();
  const card = studioCard(step.name, loaded);
  if (card === undefined) return fallback;
  return (
    <StudioFrame
      studio={card.studio}
      fallback={fallback}
      part={{
        kind: "card",
        id: card.tool,
        props: {
          name: step.name,
          args: argsOf(step),
          ...(step.result === undefined
            ? {}
            : {
                result: step.result.output.text,
                data: step.result.data,
                isError: step.result.isError === true,
              }),
          running: step.running === true,
        },
      }}
    />
  );
}
