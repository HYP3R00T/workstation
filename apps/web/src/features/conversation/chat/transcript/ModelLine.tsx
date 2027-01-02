// The line where a conversation went on with another model: the logo and name of the one before and of the new one,
// between two waves.

import type { ModelRef, ProviderState } from "@workstation/protocol";
import { cn } from "@workstation/ui";
import { ArrowRightIcon } from "lucide-react";
import { type ReactNode, useMemo } from "react";
import { useModelNames } from "@/features/agent/models/model-names.ts";
import { ModelLogo } from "@/features/agent/models/ProviderLogo.tsx";
import { modelChanges, writer } from "./model-changes.ts";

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
export type Named = { model: ModelRef; name: string; providerName: string };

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
      className="flex items-center gap-3.5 text-[13px] text-muted-foreground"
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

type Turns = Parameters<typeof modelChanges>[0];

/** Names models as the chat shows them. */
export function useNamed(
  models: readonly ModelRef[],
  state: ProviderState | undefined,
): (model: ModelRef) => Named {
  const providerName = (id: string) =>
    state?.providers.find((provider) => provider.id === id)?.name ?? id;
  const names = useModelNames(
    [...new Set(models.map(({ provider }) => provider))].map(
      (id) => [id, providerName(id)] as const,
    ),
  );
  return (model) => ({
    model,
    name: names[`${model.provider}/${model.modelId}`] ?? model.modelId,
    providerName: providerName(model.provider),
  });
}

/** The model that wrote each turn, by the turn's place. */
export function useWriters(
  all: Turns,
  state: ProviderState | undefined,
): (index: number) => Named | undefined {
  const writers = useMemo(() => all.map(writer), [all]);
  const named = useNamed(
    writers.filter((model) => model !== undefined),
    state,
  );
  return (index) => {
    const model = writers[index];
    return model && named(model);
  };
}

/** Gives the line that stands before a turn, if any; for the number of turns, the one at the end. */
export function useModelLines(
  all: Turns,
  chosen: Parameters<typeof modelChanges>[1],
  state: ProviderState | undefined,
): (index: number) => ReactNode {
  const changes = useMemo(() => modelChanges(all, chosen), [all, chosen]);
  const named = useNamed(
    changes.flatMap(({ from, to }) => [from, to]),
    state,
  );
  return (index) => {
    const change = changes.find((one) => one.index === index);
    if (change === undefined) return null;
    const from = named(change.from);
    const to = named(change.to);
    // The same model from elsewhere would look like no change at all.
    const same = from.name === to.name;
    const told = (one: Named) =>
      same ? { ...one, name: `${one.name}, ${one.providerName}` } : one;
    return <ModelLine key={`model-${index}`} from={told(from)} to={told(to)} />;
  };
}
