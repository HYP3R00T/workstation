// A studio's own card for a call of one of its tools, in the chat. If the card throws, the usual line is drawn instead.

import type { ToolCardProps } from "@workstation/studio-api";
import { ErrorBoundary } from "@workstation/ui";
import { createElement, type FunctionComponent, type ReactNode } from "react";
import {
  openStudio,
  studioCard,
  useStudios,
} from "@/features/studios/runtime.ts";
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
    <ErrorBoundary where="studio card" fallback={fallback}>
      {createElement(card.component as FunctionComponent<ToolCardProps>, {
        name: step.name,
        args: argsOf(step),
        ...(step.result === undefined
          ? {}
          : { result: step.result.output.text, isError: step.result.isError }),
        running: step.running === true,
        open: (screen: string, params?: Record<string, string>) =>
          openStudio({ studio: card.studio, screen, params: params ?? {} }),
      })}
    </ErrorBoundary>
  );
}
