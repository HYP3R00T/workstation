// The line where a conversation went on with another model: the logo and name of the one before and of the new one,
// between two waves.

import type { ModelRef, ProviderState } from "@workstation/protocol";
import { cn } from "@workstation/ui";
import { ArrowRightIcon } from "lucide-react";
import { type ReactNode, useMemo } from "react";
import { useModelNames } from "@/features/agent/models/model-names.ts";
import { ModelLogo } from "@/features/agent/models/ProviderLogo.tsx";
import { modelChanges } from "./model-changes.ts";

const WAVE = `url("data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="6"><path d="M0 3Q3 0 6 3T12 3" fill="none" stroke="#000"/></svg>',
)}")`;

function Wave() {
  return (
    <span
      className="h-1.5 min-w-4 flex-1 bg-foreground/25"
      style={{ maskImage: WAVE, maskRepeat: "repeat-x" }}
    />
  );
}

/** A model as the line shows it. */
type Named = { model: ModelRef; name: string; providerName: string };

function Model({
  named: { model, name, providerName },
  className,
}: {
  named: Named;
  className?: string;
}) {
  return (
    <span className={cn("flex min-w-0 items-center gap-1.5", className)}>
      <ModelLogo
        provider={model.provider}
        providerName={providerName}
        modelId={model.modelId}
        className="size-3.5 shrink-0"
      />
      <span className="truncate">{name}</span>
    </span>
  );
}

export function ModelLine({ from, to }: { from: Named; to: Named }) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: an hr cannot hold the models' names
    <div
      role="separator"
      aria-label={`Changed from ${from.name} to ${to.name}`}
      className="flex items-center gap-3 text-xs text-muted-foreground"
    >
      <Wave />
      {/* Names are cut before the waves are gone. */}
      <span className="flex min-w-0 items-center gap-2">
        <Model named={from} />
        <ArrowRightIcon className="size-3 shrink-0" aria-hidden="true" />
        <Model named={to} className="text-foreground" />
      </span>
      <Wave />
    </div>
  );
}

/** Gives the line that stands before a turn, if any; for the number of turns, the one at the end. */
export function useModelLines(
  all: Parameters<typeof modelChanges>[0],
  chosen: Parameters<typeof modelChanges>[1],
  state: ProviderState | undefined,
): (index: number) => ReactNode {
  const changes = useMemo(() => modelChanges(all, chosen), [all, chosen]);
  const providerName = (id: string) =>
    state?.providers.find((provider) => provider.id === id)?.name ?? id;
  const names = useModelNames(
    [
      ...new Set(
        changes.flatMap(({ from, to }) => [from.provider, to.provider]),
      ),
    ].map((id) => [id, providerName(id)] as const),
  );
  return (index) => {
    const change = changes.find((one) => one.index === index);
    if (change === undefined) return null;
    const named = (model: ModelRef, beside: ModelRef): Named => {
      const nameOf = ({ provider, modelId }: ModelRef) =>
        names[`${provider}/${modelId}`] ?? modelId;
      const name = nameOf(model);
      const provider = providerName(model.provider);
      return {
        model,
        // The same model from elsewhere would look like no change at all.
        name: name === nameOf(beside) ? `${name}, ${provider}` : name,
        providerName: provider,
      };
    };
    const { from, to } = change;
    return (
      <ModelLine
        key={`model-${index}`}
        from={named(from, to)}
        to={named(to, from)}
      />
    );
  };
}
