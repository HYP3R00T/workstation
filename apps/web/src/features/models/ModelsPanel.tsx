// Agents & Providers, in three columns that each scroll on their own: the providers; the chosen provider, with its
// sign-in actions and its models to add to the model picker; and the model picker's list, in the owner's order, which
// a grip drags (or arrow keys move) up and down. On a narrow page one column shows at a time. Core runs every sign-in
// and keeps the credentials; this page only shows what Core asks and sends back the answers. A secret answer is typed
// into a password field and never shown again.
import type {
  LoginState,
  ModelInfo,
  ProviderInfo,
  ProviderState,
} from "@workstation/protocol";
import {
  Button,
  ControlButton,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tabs,
  TabsList,
  TabsTrigger,
} from "@workstation/ui";
import {
  ArrowLeftIcon,
  CheckIcon,
  ExternalLinkIcon,
  GiftIcon,
  GripVerticalIcon,
  PlusIcon,
  UnplugIcon,
  XIcon,
} from "lucide-react";
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { usePreferences } from "@/features/preferences/use-preferences.tsx";
import { call } from "../../lib/api.ts";
import { pickerChoices } from "./ModelPicker.tsx";
import { ProviderLogo } from "./ProviderLogo.tsx";

/** "Echo" or "OpenAI · gpt-5.6-sol", for the header. */
const SELECTED_KEY = "workstation.providers.selected";
const FREE_ONLY_KEY = "workstation.providers.freeOnly";

type Run = (method: string, path: string, body?: unknown) => Promise<boolean>;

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
  // Display only: it hides paid providers and models from these lists, and changes no connection.
  const [freeOnly, setFreeOnly] = useState(
    () => localStorage.getItem(FREE_ONLY_KEY) === "1",
  );
  const toggleFreeOnly = () => {
    setFreeOnly(!freeOnly);
    localStorage.setItem(FREE_ONLY_KEY, freeOnly ? "0" : "1");
  };

  const run: Run = async (method, path, body) => {
    setError(undefined);
    const problem = await call(method, path, body);
    if (problem !== undefined) setError(problem);
    return problem === undefined;
  };

  // Core leaves the built-in echo model out once a real provider is connected.
  const all = state?.providers ?? [];
  const providers = freeOnly ? all.filter((p) => p.freeModels > 0) : all;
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
      {error !== undefined ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
      <Tabs
        value={onProviders ? "providers" : "picker"}
        onValueChange={(next) => setView(next as View)}
        className="shrink-0 @3xl/page:hidden"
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
      {state === undefined ? (
        <p className="text-xs text-muted-foreground">Loading…</p>
      ) : (
        <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-6 @3xl/page:grid-cols-[minmax(11rem,0.75fr)_minmax(0,2fr)_minmax(14rem,0.9fr)]">
          <ProviderColumn
            providers={providers}
            selected={selected}
            onSelect={select}
            freeOnly={freeOnly}
            onToggleFree={toggleFreeOnly}
            className={shownOn("providers")}
          />
          {selected !== undefined ? (
            <ModelColumn
              key={selected.id}
              provider={selected}
              state={state}
              freeOnly={freeOnly}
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
  freeOnly,
  onToggleFree,
  className,
}: {
  providers: ProviderInfo[];
  selected: ProviderInfo | undefined;
  onSelect: (id: string) => void;
  freeOnly: boolean;
  onToggleFree: () => void;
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
              {freeOnly ? provider.freeModels : provider.models}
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
        <ControlButton
          label={
            freeOnly ? "Showing free models only" : "Show free models only"
          }
          aria-pressed={freeOnly}
          className={
            freeOnly ? "bg-muted text-foreground" : "text-muted-foreground"
          }
          onClick={onToggleFree}
        >
          <GiftIcon />
        </ControlButton>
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

function ModelColumn({
  provider,
  state,
  freeOnly,
  run,
  onBack,
  className,
}: {
  provider: ProviderInfo;
  state: ProviderState;
  freeOnly: boolean;
  run: Run;
  onBack: () => void;
  className: string;
}) {
  const [models, setModels] = useState<ModelInfo[] | undefined>();
  const [filter, setFilter] = useState("");
  const [list, setList] = usePickerList();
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
  }, [provider.id]);
  const words = filter.trim().toLowerCase();
  const visible = (models ?? []).filter((model) => !freeOnly || model.free);
  const shown = visible.filter(
    (model) =>
      words === "" ||
      model.id.toLowerCase().includes(words) ||
      model.name.toLowerCase().includes(words),
  );
  const signingIn = state.login?.status === "running";
  return (
    <div
      className={`@container/models flex min-h-0 min-w-0 flex-col gap-3 ${className}`}
    >
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Back to the providers"
          className="-ml-2 @3xl/page:hidden"
          onClick={onBack}
        >
          <ArrowLeftIcon />
        </Button>
        <div className="min-w-0 flex-1 basis-60">
          <h3 className="flex items-center gap-2 text-base font-semibold">
            <ProviderLogo provider={provider.id} name={provider.name} />
            {provider.name}
          </h3>
          <p className="text-muted-foreground">{connectionText(provider)}</p>
        </div>
        {provider.builtin ? null : provider.connected !== undefined ? (
          <ControlButton
            label="Disconnect"
            className="text-muted-foreground hover:text-destructive"
            onClick={() =>
              void run("DELETE", `/api/providers/${provider.id}/credential`)
            }
          >
            <UnplugIcon />
          </ControlButton>
        ) : (
          <div className="flex gap-2">
            {provider.keyUrl === undefined ? null : (
              <ControlButton
                label="Get an API key"
                className="text-muted-foreground"
                onClick={() =>
                  window.open(provider.keyUrl, "_blank", "noopener,noreferrer")
                }
              >
                <ExternalLinkIcon />
              </ControlButton>
            )}
            {provider.methods.map((method) => (
              <Button
                key={method.type}
                variant={method.type === "api_key" ? "secondary" : "default"}
                size="sm"
                disabled={signingIn}
                title={
                  method.subscription ? "Uses your subscription" : undefined
                }
                onClick={() =>
                  void run("POST", `/api/providers/${provider.id}/login`, {
                    method: method.type,
                  })
                }
              >
                {method.type === "api_key" ? "Add an API key" : method.label}
              </Button>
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
      <ul
        aria-label={`${provider.name} models`}
        className="relative -mx-2 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2"
      >
        {shown.map((model) => {
          const ref = `${provider.id}/${model.id}`;
          const added = provider.builtin || list.includes(ref);
          return (
            <li
              key={model.id}
              title={model.id}
              className="flex min-h-9 items-center gap-3 rounded-md px-2 hover:bg-muted/60"
            >
              <span className="min-w-0 flex-1 truncate">{model.name}</span>
              <span className="hidden shrink-0 gap-1 @lg/models:flex">
                {model.free && !freeOnly ? <Trait>Free</Trait> : null}
                {model.reasoning ? <Trait>Thinks</Trait> : null}
                {model.images ? <Trait>Images</Trait> : null}
                {model.contextWindow === undefined ? null : (
                  <Trait>{contextLabel(model.contextWindow)}</Trait>
                )}
              </span>
              {provider.builtin ? (
                <span className="w-28 shrink-0 text-right text-xs text-muted-foreground">
                  Always in your picker
                </span>
              ) : (
                <Button
                  variant={added ? "secondary" : "ghost"}
                  size="xs"
                  aria-pressed={added}
                  className={`w-28 shrink-0 justify-start ${added ? "" : "text-muted-foreground"}`}
                  onClick={() =>
                    setList(
                      added
                        ? list.filter((item) => item !== ref)
                        : [...list, ref],
                    )
                  }
                >
                  {added ? <CheckIcon /> : <PlusIcon />}
                  {added ? "In your picker" : "Add to picker"}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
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
  /** The row being dragged by its grip, and where it would land. Pointer events, so touch works too. */
  const [drag, setDrag] = useState<{ from: number; to: number }>();
  const listRef = useRef<HTMLOListElement>(null);
  const byId = new Map(state.providers.map((p) => [p.id, p]));
  const move = (from: number, to: number) => {
    if (to < 0 || to >= list.length || from === to) return;
    const next = [...list];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item as string);
    setList(next);
  };
  /** The row under a height on the screen, or the nearest end. */
  const rowAt = (y: number): number | undefined => {
    const rows = listRef.current?.querySelectorAll("[data-picker-row]");
    if (rows === undefined || rows.length === 0) return undefined;
    let index = 0;
    for (const [at, row] of [...rows].entries()) {
      if (y >= row.getBoundingClientRect().top) index = at;
    }
    return index;
  };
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
        ref={listRef}
        aria-label="Model picker order"
        className="relative -mx-2 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2"
      >
        {list.map((ref, index) => {
          const { provider: providerId, modelId } = splitRef(ref);
          const provider = byId.get(providerId);
          const usable = provider?.connected !== undefined;
          const current =
            state.model.provider === providerId &&
            state.model.modelId === modelId;
          return (
            <li
              key={ref}
              data-picker-row={index}
              className={`group flex items-center gap-2 rounded-lg py-1.5 pr-1 pl-1 ${
                drag?.from === index
                  ? "opacity-40"
                  : drag !== undefined && drag.to === index
                    ? "bg-background"
                    : "hover:bg-background/70"
              }`}
            >
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={`Move ${modelId}: drag, or press the up and down arrows`}
                title="Drag to reorder"
                className="cursor-grab touch-none text-muted-foreground/50 group-hover:text-muted-foreground hover:bg-transparent active:translate-y-0 active:cursor-grabbing"
                onKeyDown={(event) => {
                  if (event.key === "ArrowUp" || event.key === "ArrowDown") {
                    event.preventDefault();
                    move(index, index + (event.key === "ArrowUp" ? -1 : 1));
                  }
                }}
                onPointerDown={(event) => {
                  event.currentTarget.setPointerCapture(event.pointerId);
                  setDrag({ from: index, to: index });
                }}
                onPointerMove={(event) => {
                  if (drag === undefined) return;
                  const to = rowAt(event.clientY);
                  if (to !== undefined && to !== drag.to) {
                    setDrag({ ...drag, to });
                  }
                }}
                onPointerUp={() => {
                  if (drag !== undefined) move(drag.from, drag.to);
                  setDrag(undefined);
                }}
                onPointerCancel={() => setDrag(undefined)}
              >
                <GripVerticalIcon aria-hidden="true" className="size-3.5" />
              </Button>
              <span className="min-w-0 flex-1 leading-snug" title={ref}>
                <span className="block truncate">{modelId}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {provider?.name ?? providerId}
                  {usable ? "" : ", not connected yet"}
                </span>
              </span>
              {current ? (
                <span className="shrink-0 text-xs text-muted-foreground">
                  In use
                </span>
              ) : null}
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={`Remove ${modelId} from your model picker`}
                title="Remove"
                className="text-muted-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100 max-[900px]:opacity-100"
                onClick={() => setList(list.filter((item) => item !== ref))}
              >
                <XIcon />
              </Button>
            </li>
          );
        })}
      </ol>
      <TitleModel state={state} />
    </aside>
  );
}

/** "" stands for no title model: titles are the first message's start. A Select item needs a non-empty value. */
const FIRST_WORDS = "first-words";

/** Which model names new conversations, from the picker's models; or none, to use the first message's start. */
function TitleModel({ state }: { state: ProviderState }) {
  const preferences = usePreferences();
  const value = (preferences.value("chat.titleModel") as string) || FIRST_WORDS;
  const items = [
    { value: FIRST_WORDS, label: "First words, no model" },
    ...pickerChoices(
      state,
      (preferences.value("models.enabled") as string[]) ?? [],
    ).map((choice) => ({
      value: `${choice.provider}/${choice.modelId}`,
      label: choice.label,
    })),
  ];
  if (!items.some((item) => item.value === value))
    items.push({ value, label: value });
  return (
    <div className="grid gap-1.5 pt-4">
      <Label htmlFor="title-model">Conversation titles</Label>
      <Select
        items={items}
        value={value}
        onValueChange={(next) =>
          void preferences.set(
            "chat.titleModel",
            next === FIRST_WORDS || next === null ? null : next,
          )
        }
      >
        <SelectTrigger id="title-model" className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

const STATUS_TEXT: Record<LoginState["status"], string> = {
  running: "Signing in",
  done: "Connected",
  failed: "Sign-in failed",
  cancelled: "Sign-in cancelled",
};

/** The sign-in in progress, or how the last one ended, as a dialog over the page until it is dismissed. */
function LoginDialog({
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
                ? "Add its models to the model picker from the list beside it."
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
              <p role="alert" className="text-xs text-destructive">
                {login.error}
              </p>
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
            <Button
              key={option.id}
              variant="outline"
              size="sm"
              title={option.description}
              onClick={() => void answer(option.id)}
            >
              {option.label}
            </Button>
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
