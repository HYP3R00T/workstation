// The line where a conversation went on with another model: a wave on both sides of its logo and name.

import type { ProviderState } from "@workstation/protocol";
import { type ReactNode, useMemo } from "react";
import { useModelNames } from "@/features/agent/models/model-names.ts";
import { ModelLogo } from "@/features/agent/models/ProviderLogo.tsx";
import { type ModelChange, modelChanges } from "./model-changes.ts";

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

export function ModelLine({
  change: { to },
  name,
  providerName,
}: {
  change: ModelChange;
  name: string;
  providerName: string;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: an hr cannot hold the model's name
    <div
      role="separator"
      aria-label={`From here on: ${name}`}
      className="flex items-center gap-3 text-xs text-muted-foreground"
    >
      <Wave />
      <span className="flex min-w-0 items-center gap-1.5">
        <ModelLogo
          provider={to.provider}
          providerName={providerName}
          modelId={to.modelId}
          className="size-3.5"
        />
        <span className="truncate">{name}</span>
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
    const nameOf = ({ provider, modelId }: ModelChange["to"]) =>
      names[`${provider}/${modelId}`] ?? modelId;
    const name = nameOf(change.to);
    const provider = providerName(change.to.provider);
    return (
      <ModelLine
        key={`model-${index}`}
        change={change}
        // The same model from elsewhere would look like no change at all.
        name={name === nameOf(change.from) ? `${name}, ${provider}` : name}
        providerName={provider}
      />
    );
  };
}
