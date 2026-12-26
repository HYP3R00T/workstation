// Preferences › Models & providers › Accounts and models, in three columns that each scroll on their own: the providers; the chosen provider, with its
// sign-in actions and its models to add to the model picker; and the model picker's list, in the owner's order, which
// a grip drags (or arrow keys move) up and down. On a narrow page one column shows at a time. Core runs every sign-in
// and keeps the credentials; this page only shows what Core asks and sends back the answers. A secret answer is typed
// into a password field and never shown again.

import type { ProviderState } from "@workstation/protocol";
import { ErrorLine, Tabs, TabsList, TabsTrigger } from "@workstation/ui";
import { useState } from "react";
import { call } from "@/lib/api.ts";
import { LoginDialog } from "./LoginDialog.tsx";
import { ModelColumn } from "./ModelColumn.tsx";
import {
  isOnly,
  ONLY,
  ONLY_KEY,
  type Only,
  type Run,
  SELECTED_KEY,
  usePickerList,
  type View,
} from "./model-lists.ts";
import { PickerColumn } from "./PickerColumn.tsx";
import { ProviderColumn } from "./ProviderColumn.tsx";

export function ModelsPanel({ state }: { state: ProviderState | undefined }) {
  const [error, setError] = useState<string | undefined>();
  const [selectedId, setSelectedId] = useState<string | undefined>(
    () => localStorage.getItem(SELECTED_KEY) ?? undefined,
  );
  const [view, setView] = useState<View>("providers");
  const [list] = usePickerList();
  // Display only: it narrows these lists, and changes no connection.
  const [only, setOnly] = useState<Only | undefined>(() => {
    const kept = localStorage.getItem(ONLY_KEY);
    return isOnly(kept) ? kept : undefined;
  });
  const narrow = (next: Only | undefined) => {
    setOnly(next);
    localStorage.setItem(ONLY_KEY, next ?? "");
  };

  const run: Run = async (method, path, body) => {
    setError(undefined);
    const problem = await call(method, path, body);
    if (problem !== undefined) setError(problem);
    return problem === undefined;
  };

  // Core leaves the built-in echo model out once a real provider is connected.
  const all = state?.providers ?? [];
  const providers =
    only === undefined ? all : all.filter((p) => ONLY[only].count(p) > 0);
  const selected =
    providers.find((provider) => provider.id === selectedId) ??
    providers.find((provider) => provider.id === state?.model.provider) ??
    providers[0];
  const select = (id: string) => {
    setSelectedId(id);
    localStorage.setItem(SELECTED_KEY, id);
    setView("models");
  };
  // On a narrow page only the column in view shows; from 48rem all three do.
  const shownOn = (column: View) =>
    view === column ? "" : "@max-3xl/page:hidden";
  const onProviders = view !== "picker";

  return (
    <section
      aria-label="Agents and providers"
      className="@container/page flex h-full min-h-0 flex-col gap-4 text-sm"
    >
      <LoginDialog
        login={state?.login}
        provider={all.find((p) => p.id === state?.login?.provider)}
        run={run}
      />
      {error !== undefined ? <ErrorLine>{error}</ErrorLine> : null}
      {/* Only on a narrow page, where one column shows at a time; a wide one shows all three. */}
      <div className="shrink-0 @3xl/page:hidden">
        <Tabs
          value={onProviders ? "providers" : "picker"}
          onValueChange={(next) => setView(next as View)}
        >
          <TabsList aria-label="Show">
            <TabsTrigger value="providers" className="px-2.5">
              Providers
            </TabsTrigger>
            <TabsTrigger value="picker" className="px-2.5">
              Your model picker ({list.length})
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
      {state === undefined ? (
        <p className="text-xs text-muted-foreground">Loading…</p>
      ) : (
        <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-6 @3xl/page:grid-cols-[minmax(11rem,0.75fr)_minmax(0,2fr)_minmax(14rem,0.9fr)]">
          <ProviderColumn
            providers={providers}
            selected={selected}
            onSelect={select}
            only={only}
            onOnly={narrow}
            className={shownOn("providers")}
          />
          {selected !== undefined ? (
            <ModelColumn
              key={selected.id}
              provider={selected}
              state={state}
              only={only}
              onProvider={select}
              run={run}
              onBack={() => setView("providers")}
              className={shownOn("models")}
            />
          ) : null}
          <PickerColumn state={state} className={shownOn("picker")} />
        </div>
      )}
    </section>
  );
}
