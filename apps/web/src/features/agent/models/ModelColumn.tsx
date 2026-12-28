// One provider's models, each with whether it is in the picker.

import type {
  ExtraModelKind,
  ExtraModels,
  ModelInfo,
  ModelKind,
  ProviderInfo,
  ProviderState,
} from "@workstation/protocol";
import { Button, Hint, IconButton, Input } from "@workstation/ui";
import {
  ArrowLeftIcon,
  CheckIcon,
  ExternalLinkIcon,
  KeyRoundIcon,
  PlusIcon,
} from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { read } from "@/lib/api.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { usePreferences } from "@/state/settings/preferences.tsx";
import {
  connectionText,
  contextLabel,
  ONLY,
  type Only,
  type Run,
  usePickerList,
} from "./model-lists.ts";
import { EditModel, ProviderActions } from "./ProviderActions.tsx";
import { ModelLogo, ProviderLogo } from "./ProviderLogo.tsx";

/** What models do, the special ones first: they are few and easily missed among the chat models. */
const KINDS: { kind: ModelKind; title: string }[] = [
  { kind: "decision", title: "Make decisions" },
  { kind: "image", title: "Draw pictures" },
  { kind: "chat", title: "Chat and work" },
];

export function ModelColumn({
  provider,
  state,
  only,
  onProvider,
  run,
  onBack,
  className,
}: {
  provider: ProviderInfo;
  state: ProviderState;
  only: Only | undefined;
  onProvider: (id: string) => void;
  run: Run;
  onBack: () => void;
  className: string;
}) {
  const [models, setModels] = useState<ModelInfo[] | undefined>();
  const [filter, setFilter] = useState("");
  const [changes, setChanges] = useState(0);
  const changed = () => setChanges((count) => count + 1);
  const [list, setList] = usePickerList();
  // biome-ignore lint/correctness/useExhaustiveDependencies: what a sign-in reaches changes when it is made or ended.
  useEffect(() => {
    let live = true;
    void read<{ models: ModelInfo[] }>(
      `/api/providers/${provider.id}/models`,
    ).then((body) => {
      if (live) setModels(body?.models ?? []);
    });
    return () => {
      live = false;
    };
  }, [provider.id, provider.connected, provider.models, changes]);
  const words = filter.trim().toLowerCase();
  const visible = (models ?? []).filter(
    (model) => only === undefined || ONLY[only].has(model),
  );
  const shown = visible.filter(
    (model) =>
      words === "" ||
      model.id.toLowerCase().includes(words) ||
      model.name.toLowerCase().includes(words),
  );
  const signingIn = state.login?.status === "running";
  const groups = KINDS.map((group) => ({
    ...group,
    models: shown.filter((model) => model.kind === group.kind),
  })).filter((group) => group.models.length > 0);
  const row = (model: ModelInfo) => {
    const ref = `${provider.id}/${model.id}`;
    const added = provider.builtin || list.includes(ref);
    return (
      <Hint
        key={model.id}
        label={model.id}
        render={
          <li className="flex min-h-9 items-center gap-3 rounded-md px-2 hover:bg-muted/60" />
        }
      >
        <ModelLogo
          provider={provider.id}
          providerName={provider.name}
          modelId={model.id}
        />
        <span className="min-w-0 flex-1 truncate">{model.name}</span>
        <span className="hidden shrink-0 gap-1 @lg/models:flex">
          {model.kind === "decision" ? <Trait>Decides</Trait> : null}
          {model.kind === "image" ? <Trait>Draws</Trait> : null}
          {model.free && only !== "free" ? <Trait>Free</Trait> : null}
          {model.reasoning ? <Trait>Thinks</Trait> : null}
          {model.images ? <Trait>Sees images</Trait> : null}
          {model.contextWindow === undefined ? null : (
            <Trait>{contextLabel(model.contextWindow)}</Trait>
          )}
        </span>
        {provider.address === undefined ? null : (
          <EditModel
            key={JSON.stringify(model)}
            provider={provider.id}
            model={model}
            onSaved={changed}
          />
        )}
        {provider.builtin ? (
          <span className="w-28 shrink-0 text-right text-xs text-muted-foreground">
            Always in your picker
          </span>
        ) : model.connectAt !== undefined ? (
          <Hint
            label="This sign-in does not reach it: it needs an API key of its own, which leaves the sign-in as it is."
            render={
              <Button
                variant="ghost"
                size="xs"
                className="w-28 shrink-0 justify-start text-muted-foreground"
                onClick={() => onProvider(model.connectAt as string)}
              />
            }
          >
            <KeyRoundIcon />
            Needs a key
          </Hint>
        ) : provider.connected === undefined ? null : model.kind !== "chat" ? (
          <UseButton kind={model.kind} model={ref} />
        ) : (
          <Button
            variant={added ? "secondary" : "ghost"}
            size="xs"
            aria-pressed={added}
            className={`w-28 shrink-0 justify-start ${added ? "" : "text-muted-foreground"}`}
            onClick={() =>
              setList(
                added ? list.filter((item) => item !== ref) : [...list, ref],
              )
            }
          >
            {added ? <CheckIcon /> : <PlusIcon />}
            {added ? "In your picker" : "Add to picker"}
          </Button>
        )}
      </Hint>
    );
  };
  return (
    <div
      className={`@container/models flex min-h-0 min-w-0 flex-col gap-3 ${className}`}
    >
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <IconButton
          label="Back to the providers"
          className="-ml-2 @3xl/page:hidden"
          onClick={onBack}
        >
          <ArrowLeftIcon />
        </IconButton>
        <div className="min-w-0 flex-1 basis-60">
          <h3 className="flex items-center gap-2 text-base font-semibold">
            <ProviderLogo provider={provider.id} name={provider.name} />
            {provider.name}
          </h3>
          <p className="text-muted-foreground">{connectionText(provider)}</p>
        </div>
        {provider.builtin ? null : (
          <ProviderActions
            provider={provider}
            run={run}
            onProvider={onProvider}
            onModels={changed}
          />
        )}
        {provider.builtin || provider.connected !== undefined ? null : (
          <div className="flex gap-2">
            {provider.keyUrl === undefined ? null : (
              <IconButton
                label="Get an API key"
                className="text-muted-foreground"
                onClick={() =>
                  window.open(provider.keyUrl, "_blank", "noopener,noreferrer")
                }
              >
                <ExternalLinkIcon />
              </IconButton>
            )}
            {provider.methods.map((method) => (
              <Hint
                key={method.type}
                label={
                  method.subscription ? "Uses your subscription" : undefined
                }
                render={
                  <Button
                    variant={
                      method.type === "api_key" ? "secondary" : "default"
                    }
                    size="sm"
                    disabled={signingIn}
                    onClick={() =>
                      void run("POST", `/api/providers/${provider.id}/login`, {
                        method: method.type,
                      })
                    }
                  />
                }
              >
                {method.type === "api_key" ? "Add an API key" : method.label}
              </Hint>
            ))}
          </div>
        )}
      </div>
      <div className="flex items-center gap-3 pt-2">
        <h4 className="font-medium">
          Models
          <span className="ml-1.5 font-normal text-muted-foreground tabular-nums">
            {models === undefined ? "" : visible.length}
          </span>
        </h4>
        {visible.length > 6 ? (
          <Input
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            placeholder="Find a model"
            aria-label="Find a model"
            className="ml-auto h-7 max-w-56"
          />
        ) : null}
      </div>
      {models === undefined ? (
        <p className="text-muted-foreground">Loading…</p>
      ) : null}
      {models !== undefined && shown.length === 0 ? (
        <p className="text-muted-foreground">
          {words === ""
            ? "This provider lists no models."
            : "No model matches."}
        </p>
      ) : null}
      <div className="relative -mx-2 min-h-0 flex-1 overflow-y-auto px-2">
        {groups.map(({ kind, title, models: items }) => (
          <div key={kind} className="pb-3">
            {groups.length > 1 ? (
              <h5 className="px-2 pt-1 pb-1 text-xs font-semibold text-foreground/80">
                {title}
              </h5>
            ) : null}
            <ul
              aria-label={`${provider.name}: ${title}`}
              className="flex flex-col gap-0.5"
            >
              {items.map(row)}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}

const USES = {
  decision: { key: "tools.decisionModel", use: "Decide with", used: "Decides" },
  image: { key: "tools.imageModel", use: "Draw with", used: "Draws" },
} as const;

/** Makes a model the one its tool uses, or gives the choice back to Core. */
function UseButton({ kind, model }: { kind: ExtraModelKind; model: string }) {
  const preferences = usePreferences();
  const { key, use, used } = USES[kind];
  const picked = String(preferences.value(key) ?? "");
  const { value } = useFetched<ExtraModels>(
    `/api/extra-models/${kind}`,
    0,
    picked,
  );
  const on = (picked === "" ? value?.using : picked) === model;
  return (
    <Hint
      label={
        !on
          ? "Agents use it unless they name another"
          : picked === ""
            ? "Core picked it: agents use it unless they name another"
            : "Your choice: press to let Core pick again"
      }
      render={
        <Button
          variant={on ? "secondary" : "ghost"}
          size="xs"
          aria-pressed={on}
          className={`w-28 shrink-0 justify-start ${on ? "" : "text-muted-foreground"}`}
          onClick={() =>
            void preferences.set(key, picked === model ? null : model)
          }
        />
      }
    >
      {on ? <CheckIcon /> : <PlusIcon />}
      {on ? used : use}
    </Hint>
  );
}

function Trait({ children }: { children: ReactNode }) {
  return (
    <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
      {children}
    </span>
  );
}
