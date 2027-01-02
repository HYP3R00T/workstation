// The models' own names ("GPT-6 Luna"), not their ids ("gpt-6-luna"), for the model control. Fetched once per
// provider and kept for the page's life; an id stands in until its name arrives.

import type { ModelInfo } from "@workstation/protocol";
import { useEffect, useState } from "react";
import { read } from "@/lib/api.ts";

const loaded = new Map<string, Promise<ModelInfo[]>>();

/** Core may be away for a moment as it starts again: that is no empty list. */
const TRIES = 15;
const WAIT_MS = 1000;

async function readModels(provider: string): Promise<ModelInfo[] | undefined> {
  const path = `/api/providers/${encodeURIComponent(provider)}/models`;
  for (let tries = 1; ; tries++) {
    const body = await read<{ models: ModelInfo[] }>(path);
    if (body !== undefined || tries === TRIES) return body?.models;
    await new Promise((resolve) => setTimeout(resolve, WAIT_MS));
  }
}

export function modelsOf(provider: string): Promise<ModelInfo[]> {
  let found = loaded.get(provider);
  if (found === undefined) {
    found = readModels(provider).then((models) => {
      if (models === undefined) loaded.delete(provider);
      return models ?? [];
    });
    loaded.set(provider, found);
  }
  return found;
}

/** A provider's list changed: it is read again where it is next asked for. */
export function forgetModels(provider: string): void {
  loaded.delete(provider);
}

/** A model's name without its provider's, which the list shows as a heading: "OpenRouter: Free" becomes "Free". */
function shortName(name: string, providerName: string): string {
  const prefix = new RegExp(
    `^${providerName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*[:/·-]\\s*`,
    "i",
  );
  return name.replace(prefix, "") || name;
}

/** Names by "provider/model", for the providers given as [id, name]. */
export function useModelNames(
  providers: readonly (readonly [string, string])[],
): Record<string, string> {
  const [names, setNames] = useState<Record<string, string>>({});
  const key = providers.map(([id]) => id).join(",");
  // biome-ignore lint/correctness/useExhaustiveDependencies: the ids in `key` are what the fetches depend on
  useEffect(() => {
    let live = true;
    for (const [id, providerName] of providers) {
      void modelsOf(id).then((models) => {
        if (!live) return;
        setNames((current) => {
          const next = { ...current };
          for (const model of models)
            next[`${id}/${model.id}`] = shortName(model.name, providerName);
          return next;
        });
      });
    }
    return () => {
      live = false;
    };
  }, [key]);
  return names;
}

/** Every model a provider offers, fetched the first time it is asked for; undefined until it arrives. */
export function useProviderModels(
  provider: string | undefined,
): ModelInfo[] | undefined {
  const [models, setModels] = useState<{ id: string; list: ModelInfo[] }>();
  useEffect(() => {
    if (provider === undefined) return;
    let live = true;
    void modelsOf(provider).then((list) => {
      if (live) setModels({ id: provider, list });
    });
    return () => {
      live = false;
    };
  }, [provider]);
  return models !== undefined && models.id === provider
    ? models.list
    : undefined;
}
