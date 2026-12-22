// The providers, connected ones first.

import type { ProviderInfo } from "@workstation/protocol";
import { Button, IconButton, Input } from "@workstation/ui";
import { PlusIcon } from "lucide-react";
import { useState } from "react";
import { FormDialog, type FormSpec } from "@/components/dialogs.tsx";
import { ONLY, type Only } from "./model-lists.ts";
import { addProviderSpec } from "./ProviderActions.tsx";
import { ProviderLogo } from "./ProviderLogo.tsx";

export function ProviderColumn({
  providers,
  selected,
  onSelect,
  only,
  onOnly,
  className,
}: {
  providers: ProviderInfo[];
  selected: ProviderInfo | undefined;
  onSelect: (id: string) => void;
  only: Only | undefined;
  onOnly: (only: Only | undefined) => void;
  className: string;
}) {
  const [filter, setFilter] = useState("");
  const [adding, setAdding] = useState<FormSpec>();
  const words = filter.trim().toLowerCase();
  const matches = (provider: ProviderInfo) =>
    words === "" ||
    provider.name.toLowerCase().includes(words) ||
    provider.id.includes(words);
  const connected = providers.filter(
    (p) => (p.builtin || p.connected !== undefined) && matches(p),
  );
  const available = providers.filter(
    (p) => !p.builtin && p.connected === undefined && matches(p),
  );
  const row = (provider: ProviderInfo) => {
    const isSelected = provider.id === selected?.id;
    return (
      <li key={provider.id}>
        <Button
          variant="ghost"
          aria-current={isSelected ? "true" : undefined}
          onClick={() => onSelect(provider.id)}
          className="w-full justify-start gap-2 px-2 font-normal aria-[current=true]:bg-muted aria-[current=true]:font-medium"
        >
          <ProviderLogo provider={provider.id} name={provider.name} />
          <span className="min-w-0 flex-1 truncate text-left">
            {provider.name}
          </span>
          {provider.builtin ? null : (
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
              {only === undefined
                ? provider.models
                : ONLY[only].count(provider)}
            </span>
          )}
        </Button>
      </li>
    );
  };
  const group = (title: string, items: ProviderInfo[]) =>
    items.length === 0 ? null : (
      <div className="flex flex-col gap-0.5">
        <h4 className="px-2 pt-3 pb-1 text-xs font-semibold text-foreground/80">
          {title}
        </h4>
        <ul className="flex flex-col gap-0.5">{items.map(row)}</ul>
      </div>
    );
  return (
    <div className={`flex min-h-0 min-w-0 flex-col gap-2 ${className}`}>
      <div className="flex items-center gap-2">
        <h3 className="flex-1 text-base font-semibold">Providers</h3>
        {(Object.keys(ONLY) as Only[]).map((id) => {
          const { icon: Icon, label } = ONLY[id];
          return (
            <IconButton
              key={id}
              label={label}
              aria-pressed={only === id}
              className={
                only === id
                  ? "bg-muted text-foreground"
                  : "text-muted-foreground"
              }
              onClick={() => onOnly(only === id ? undefined : id)}
            >
              <Icon />
            </IconButton>
          );
        })}
      </div>
      <div className="flex items-center gap-1">
        <Input
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          placeholder="Find a provider"
          aria-label="Find a provider"
        />
        <IconButton
          label="Add models by address"
          className="text-muted-foreground"
          onClick={() => setAdding(addProviderSpec(onSelect))}
        >
          <PlusIcon />
        </IconButton>
      </div>
      <FormDialog spec={adding} onClose={() => setAdding(undefined)} />
      <nav
        aria-label="Providers"
        className="relative -mx-2 min-h-0 flex-1 overflow-y-auto px-2"
      >
        {group("Connected", connected)}
        {group("Available", available)}
      </nav>
    </div>
  );
}
