// Preferences › Models › Providers, in three columns that each scroll on their own: the providers; the chosen provider, with its
// sign-in actions and its models to add to the model picker; and the model picker's list, in the owner's order, which
// a grip drags (or arrow keys move) up and down. On a narrow page one column shows at a time. Core runs every sign-in
// and keeps the credentials; this page only shows what Core asks and sends back the answers. A secret answer is typed
// into a password field and never shown again.
import type {
  ExtraModelKind,
  ExtraModels,
  LoginState,
  ModelInfo,
  ModelKind,
  ProviderInfo,
  ProviderState,
} from "@workstation/protocol";
import {
  Button,
  ComingSoonBadge,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  ErrorLine,
  Hint,
  IconButton,
  Input,
  ReorderGrip,
  Tabs,
  TabsList,
  TabsTrigger,
  useReorder,
} from "@workstation/ui";
import {
  ArrowLeftIcon,
  CheckIcon,
  ExternalLinkIcon,
  GiftIcon,
  ImageIcon,
  KeyRoundIcon,
  type LucideIcon,
  PlusIcon,
  ScaleIcon,
  UnplugIcon,
  XIcon,
} from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { usePreferences } from "@/features/preferences/use-preferences.tsx";
import { call } from "../../lib/api.ts";
import { useFetched } from "../../lib/use-fetched.ts";
import { ModelLogo, ProviderLogo } from "./ProviderLogo.tsx";

/** "Echo" or "OpenAI · gpt-5.6-sol", for the header. */
const SELECTED_KEY = "workstation.providers.selected";
const ONLY_KEY = "workstation.providers.only";

/** What the lists can be narrowed to. */
type Only = "free" | ExtraModelKind;
const ONLY: Record<
  Only,
  {
    icon: LucideIcon;
    label: string;
    count: (provider: ProviderInfo) => number;
    has: (model: ModelInfo) => boolean;
  }
> = {
  free: {
    icon: GiftIcon,
    label: "Free models",
    count: (provider) => provider.freeModels,
    has: (model) => model.free,
  },
  decision: {
    icon: ScaleIcon,
    label: "Decision models: answer typed questions with odds, for decide",
    count: (provider) => provider.decisionModels,
    has: (model) => model.kind === "decision",
  },
  image: {
    icon: ImageIcon,
    label: "Image models: draw pictures, for generate_image",
    count: (provider) => provider.imageModels,
    has: (model) => model.kind === "image",
  },
};
const isOnly = (value: string | null): value is Only =>
  value !== null && value in ONLY;

export type Run = (
  method: string,
  path: string,
  body?: unknown,
) => Promise<boolean>;

function splitRef(ref: string): { provider: string; modelId: string } {
  const slash = ref.indexOf("/");
  return { provider: ref.slice(0, slash), modelId: ref.slice(slash + 1) };
}

/** The picker's list, in order, and the way to change it. */
function usePickerList(): [string[], (next: string[]) => void] {
  const preferences = usePreferences();
  const list =
    (preferences.value("models.enabled") as string[] | undefined) ?? [];
  return [list, (next) => void preferences.set("models.enabled", next)];
}

/** Which column a narrow page shows. */
type View = "providers" | "models" | "picker";

/** "200K context", "1M context". */
function contextLabel(tokens: number): string {
  return tokens >= 1_000_000
    ? `${Number((tokens / 1_000_000).toFixed(1))}M context`
    : `${Math.round(tokens / 1000)}K context`;
}

/** What a provider's connection means for the person, in a sentence. */
function connectionText(provider: ProviderInfo): string {
  if (provider.builtin) {
    return "Built in, for trying things out.";
  }
  if (provider.connected === "oauth") return "Signed in with your account.";
  if (provider.connected === "api_key") return "Connected with your API key.";
  return "Not connected.";
}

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

function ProviderColumn({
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
      <Input
        value={filter}
        onChange={(event) => setFilter(event.target.value)}
        placeholder="Find a provider"
        aria-label="Find a provider"
      />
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

/** What models do, the special ones first: they are few and easily missed among the chat models. */
const KINDS: { kind: ModelKind; title: string }[] = [
  { kind: "decision", title: "Make decisions" },
  { kind: "image", title: "Draw pictures" },
  { kind: "chat", title: "Chat and work" },
];

function ModelColumn({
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
  const [list, setList] = usePickerList();
  // biome-ignore lint/correctness/useExhaustiveDependencies: what a sign-in reaches changes when it is made or ended.
  useEffect(() => {
    let live = true;
    void fetch(`/api/providers/${provider.id}/models`)
      .then((response) => response.json())
      .then((body: { models: ModelInfo[] }) => {
        if (live) setModels(body.models);
      })
      .catch(() => {
        if (live) setModels([]);
      });
    return () => {
      live = false;
    };
  }, [provider.id, provider.connected, provider.models]);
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
        {provider.builtin ? null : provider.connected !== undefined ? (
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" disabled>
              <PlusIcon />
              Add another account
            </Button>
            <ComingSoonBadge about="Several sign-ins to one provider, such as a work and a personal ChatGPT account, each named, with one chosen per conversation." />
            <IconButton
              danger
              label="Disconnect"
              onClick={() =>
                void run("DELETE", `/api/providers/${provider.id}/credential`)
              }
            >
              <UnplugIcon />
            </IconButton>
          </div>
        ) : (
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

/** The models the picker offers, in order, across providers: drag a grip, or press its arrow keys, to move one. */
function PickerColumn({
  state,
  className,
}: {
  state: ProviderState;
  className: string;
}) {
  const [list, setList] = usePickerList();
  const byId = new Map(state.providers.map((p) => [p.id, p]));
  const reorder = useReorder(list.length, (from, to) => {
    const next = [...list];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item as string);
    setList(next);
  });
  return (
    <aside
      aria-label="Your model picker"
      className={`flex min-h-0 min-w-0 flex-col gap-1 rounded-xl bg-muted/50 p-4 ${className}`}
    >
      <h3 className="text-base font-semibold">Your model picker</h3>
      {list.length === 0 ? (
        <p className="pb-2 text-muted-foreground">
          Add models from a provider.
        </p>
      ) : null}
      <ol
        ref={(node) => {
          reorder.listRef.current = node;
        }}
        aria-label="Model picker order"
        className="relative -mx-2 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2"
      >
        {reorder.order().map((index) => {
          const ref = list[index] as string;
          const { provider: providerId, modelId } = splitRef(ref);
          const provider = byId.get(providerId);
          const usable = provider?.connected !== undefined;
          const current =
            state.model.provider === providerId &&
            state.model.modelId === modelId;
          return (
            <li
              key={ref}
              data-reorder-row={index}
              className={`group flex items-center gap-2 rounded-lg py-1.5 pr-1 pl-1 ${
                reorder.dragging === index
                  ? "bg-background shadow-sm"
                  : "hover:bg-background/70"
              }`}
            >
              <ReorderGrip
                reorder={reorder}
                index={index}
                name={modelId}
                className="text-muted-foreground/50 group-hover:text-muted-foreground"
              />
              <Hint
                label={ref}
                render={<span className="min-w-0 flex-1 leading-snug" />}
              >
                <span className="block truncate">{modelId}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {provider?.name ?? providerId}
                  {usable ? "" : ", not connected yet"}
                </span>
              </Hint>
              {current ? (
                <span className="shrink-0 text-xs text-muted-foreground">
                  In use
                </span>
              ) : null}
              <IconButton
                danger
                label={`Remove ${modelId} from your model picker`}
                className="text-muted-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100 max-[900px]:opacity-100"
                onClick={() => setList(list.filter((item) => item !== ref))}
              >
                <XIcon />
              </IconButton>
            </li>
          );
        })}
      </ol>
    </aside>
  );
}

const STATUS_TEXT: Record<LoginState["status"], string> = {
  running: "Signing in",
  done: "Connected",
  failed: "Sign-in failed",
  cancelled: "Sign-in cancelled",
};

/** The sign-in in progress, or how the last one ended, as a dialog over the page until it is dismissed. */
export function LoginDialog({
  login,
  provider,
  run,
}: {
  login: LoginState | undefined;
  provider: ProviderInfo | undefined;
  run: Run;
}) {
  const running = login?.status === "running";
  const close = () => {
    if (login === undefined) return;
    // Cancelling also clears it: there is nothing left to read about a sign-in the owner stopped.
    void (async () => {
      if (running && !(await run("POST", `/api/logins/${login.id}/cancel`))) {
        return;
      }
      await run("DELETE", `/api/logins/${login.id}`);
    })();
  };
  return (
    <Dialog
      open={login !== undefined}
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      {login !== undefined ? (
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>
              {STATUS_TEXT[login.status]}: {provider?.name ?? login.provider}
            </DialogTitle>
            <DialogDescription>
              {login.status === "done"
                ? provider !== undefined &&
                  provider.imageModels + provider.decisionModels >=
                    provider.models
                  ? "Agents can use its models from their next message."
                  : "Add its models to the model picker from the list beside it."
                : login.status === "running"
                  ? "Core runs the sign-in and keeps the credential; it is never shown back here."
                  : "Nothing was saved."}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3 text-sm">
            {running && login.authUrl !== undefined ? (
              <div className="flex flex-col gap-1.5">
                <Button
                  className="w-fit"
                  nativeButton={false}
                  render={
                    <a
                      href={login.authUrl.url}
                      target="_blank"
                      rel="noreferrer noopener"
                    />
                  }
                >
                  Open the sign-in page
                  <ExternalLinkIcon />
                </Button>
                {login.authUrl.instructions !== undefined ? (
                  <p className="text-xs text-muted-foreground">
                    {login.authUrl.instructions}
                  </p>
                ) : null}
              </div>
            ) : null}
            {running && login.deviceCode !== undefined ? (
              <div className="flex flex-col gap-1.5">
                <p className="text-xs">
                  Open{" "}
                  <a
                    href={login.deviceCode.verificationUri}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="text-primary underline underline-offset-2"
                  >
                    {login.deviceCode.verificationUri}
                  </a>{" "}
                  and enter this code:
                </p>
                <p className="w-fit rounded-md bg-muted px-3 py-1.5 font-mono text-base tracking-widest select-all">
                  {login.deviceCode.userCode}
                </p>
              </div>
            ) : null}
            {login.message !== undefined && running ? (
              <p className="text-xs text-muted-foreground">{login.message}</p>
            ) : null}
            {login.links?.map((link) => (
              <a
                key={link.url}
                href={link.url}
                target="_blank"
                rel="noreferrer noopener"
                className="w-fit text-xs text-primary underline underline-offset-2"
              >
                {link.label ?? link.url}
              </a>
            ))}
            {running && login.prompt !== undefined ? (
              <PromptForm key={login.prompt.id} login={login} run={run} />
            ) : null}
            {login.status === "failed" && login.error !== undefined ? (
              <ErrorLine>{login.error}</ErrorLine>
            ) : null}
          </div>
          <DialogFooter>
            <Button variant={running ? "outline" : "default"} onClick={close}>
              {running ? "Cancel sign-in" : "Done"}
            </Button>
          </DialogFooter>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

function PromptForm({ login, run }: { login: LoginState; run: Run }) {
  const prompt = login.prompt;
  const [value, setValue] = useState("");
  if (prompt === undefined) return null;
  const answer = (text: string) =>
    run("POST", `/api/logins/${login.id}/answer`, {
      promptId: prompt.id,
      value: text,
    });
  if (prompt.kind === "select") {
    return (
      <div className="flex flex-col gap-1 text-xs">
        <p>{prompt.message}</p>
        <div className="flex flex-wrap gap-2">
          {prompt.options?.map((option) => (
            <Hint
              key={option.id}
              label={option.description}
              render={
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void answer(option.id)}
                />
              }
            >
              {option.label}
            </Hint>
          ))}
        </div>
      </div>
    );
  }
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (value.trim() === "") return;
    void answer(value).then((ok) => {
      if (ok) setValue("");
    });
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-1 text-xs">
      <label htmlFor={`prompt-${prompt.id}`}>{prompt.message}</label>
      <div className="flex gap-2">
        <Input
          id={`prompt-${prompt.id}`}
          type={prompt.kind === "secret" ? "password" : "text"}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder={prompt.placeholder}
          autoComplete="off"
          spellCheck={false}
          autoFocus
          className="min-w-0 flex-1 font-mono"
        />
        <Button type="submit">Send</Button>
      </div>
    </form>
  );
}
