// Model providers: connect one the way Pi offers it (a sign-in page, a device code or an API key), pick a model,
// disconnect. Core runs every sign-in and keeps the credentials; this page only shows what Core asks and sends back
// the answers. A secret answer is typed into a password field and never shown again.
import type {
  LoginState,
  ModelInfo,
  ProviderInfo,
  ProviderState,
} from "@workstation/protocol";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { Switch } from "@/components/ui/switch.tsx";
import { usePreferences } from "@/features/preferences/use-preferences.tsx";
import { call } from "../../lib/api.ts";

/** "Stub model" or "OpenAI · gpt-5.6-sol", for the header. */
export function modelLabel(state: ProviderState | undefined): string {
  if (state === undefined) return "Model";
  const provider = state.providers.find((p) => p.id === state.model.provider);
  return provider?.builtin === true
    ? provider.name
    : `${provider?.name ?? state.model.provider} · ${state.model.modelId}`;
}

const BUTTON =
  "inline-flex h-7 items-center rounded-md border bg-background px-2.5 text-xs font-medium shadow-xs transition-colors hover:bg-muted disabled:pointer-events-none disabled:opacity-50";

export function ModelsPanel({
  state,
  onClose,
}: {
  state: ProviderState | undefined;
  /** Left out when the panel is shown inside Preferences. */
  onClose?: () => void;
}) {
  const [filter, setFilter] = useState("");
  const [open, setOpen] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();

  const run = async (method: string, path: string, body?: unknown) => {
    setError(undefined);
    const problem = await call(method, path, body);
    if (problem !== undefined) setError(problem);
    return problem === undefined;
  };

  const shown = useMemo(() => {
    const words = filter.trim().toLowerCase();
    return (state?.providers ?? []).filter(
      (provider) =>
        words === "" ||
        provider.name.toLowerCase().includes(words) ||
        provider.id.includes(words),
    );
  }, [state, filter]);

  return (
    <section aria-label="Models" className="h-full">
      <div className="flex flex-col gap-3 px-3 pt-1 pb-4 text-sm">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="sr-only">Models</h2>
            <p className="text-xs text-muted-foreground">
              Answering with {modelLabel(state)}.
            </p>
          </div>
          {onClose !== undefined ? (
            <button
              type="button"
              onClick={onClose}
              className="rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-muted"
            >
              Close
            </button>
          ) : null}
        </div>
        {state === undefined ? (
          <p className="text-xs text-muted-foreground">Loading…</p>
        ) : null}
        {state?.login !== undefined ? (
          <LoginCard
            login={state.login}
            provider={state.providers.find(
              (p) => p.id === state.login?.provider,
            )}
            run={run}
          />
        ) : null}
        {error !== undefined ? (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        ) : null}
        <input
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          placeholder="Find a provider"
          aria-label="Find a provider"
          className="h-8 rounded-lg border bg-background px-3 text-sm outline-none placeholder:text-muted-foreground focus:border-ring focus:ring-3 focus:ring-ring/20"
        />
        <ul className="divide-y overflow-hidden rounded-lg border bg-background">
          {shown.map((provider) => (
            <ProviderRow
              key={provider.id}
              provider={provider}
              state={state as ProviderState}
              expanded={open === provider.id}
              onToggle={() =>
                setOpen((id) => (id === provider.id ? undefined : provider.id))
              }
              run={run}
            />
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">
          Core keeps keys and sign-ins in its own owner-only file and never
          shows them here. It does not read keys from your shell or other tools'
          login files.
        </p>
      </div>
    </section>
  );
}

type Run = (method: string, path: string, body?: unknown) => Promise<boolean>;

function ProviderRow({
  provider,
  state,
  expanded,
  onToggle,
  run,
}: {
  provider: ProviderInfo;
  state: ProviderState;
  expanded: boolean;
  onToggle: () => void;
  run: Run;
}) {
  const usable = provider.builtin || provider.connected !== undefined;
  const inUse = state.model.provider === provider.id;
  const signingIn =
    state.login?.status === "running" && state.login.provider === provider.id;
  return (
    <li className="px-3 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-medium">
            {provider.name}
            {inUse ? (
              <span className="ml-2 rounded bg-emerald-100 px-1.5 py-0.5 text-[11px] text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200">
                In use
              </span>
            ) : null}
            {provider.connected !== undefined ? (
              <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-[11px] text-foreground">
                {provider.connected === "oauth" ? "Signed in" : "API key"}
              </span>
            ) : null}
          </p>
          <p className="text-xs text-muted-foreground">
            {provider.builtin
              ? "Built in, for trying Workstation without a provider"
              : `${provider.models} models`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {usable ? (
            <button type="button" onClick={onToggle} className={BUTTON}>
              {expanded ? "Hide models" : "Choose model"}
            </button>
          ) : null}
          {provider.connected !== undefined ? (
            <button
              type="button"
              onClick={() =>
                void run("DELETE", `/api/providers/${provider.id}/credential`)
              }
              className="rounded-md px-2 py-1 text-xs text-destructive hover:bg-destructive/10"
            >
              Disconnect
            </button>
          ) : (
            provider.methods.map((method) => (
              <button
                key={method.type}
                type="button"
                disabled={signingIn}
                onClick={() =>
                  void run("POST", `/api/providers/${provider.id}/login`, {
                    method: method.type,
                  })
                }
                className={BUTTON}
                title={
                  method.subscription
                    ? "Uses your subscription"
                    : method.type === "api_key"
                      ? "Paste an API key"
                      : undefined
                }
              >
                {method.type === "api_key" ? "Add API key" : method.label}
              </button>
            ))
          )}
        </div>
      </div>
      {expanded && usable ? (
        <ModelList provider={provider} state={state} run={run} />
      ) : null}
    </li>
  );
}

function ModelList({
  provider,
  state,
  run,
}: {
  provider: ProviderInfo;
  state: ProviderState;
  run: Run;
}) {
  const [models, setModels] = useState<ModelInfo[] | undefined>();
  const [filter, setFilter] = useState("");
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
  const preferences = usePreferences();
  const listOf = (key: "models.enabled" | "models.favorites") =>
    (preferences.value(key) as string[] | undefined) ?? [];
  const toggle = (key: "models.enabled" | "models.favorites", ref: string) => {
    const list = listOf(key);
    void preferences.set(
      key,
      list.includes(ref) ? list.filter((item) => item !== ref) : [...list, ref],
    );
  };
  const words = filter.trim().toLowerCase();
  const shown = (models ?? []).filter(
    (model) =>
      words === "" ||
      model.id.toLowerCase().includes(words) ||
      model.name.toLowerCase().includes(words),
  );
  return (
    <div className="mt-2 flex flex-col gap-2">
      {(models?.length ?? 0) > 8 ? (
        <input
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          placeholder="Find a model"
          aria-label="Find a model"
          className="rounded-md border border-border bg-transparent px-2 py-1 text-xs outline-none focus:border-ring"
        />
      ) : null}
      {models === undefined ? (
        <p className="text-xs text-muted-foreground">Loading…</p>
      ) : null}
      <ul className="max-h-64 overflow-y-auto rounded-md border border-border">
        {shown.map((model) => {
          const current =
            state.model.provider === provider.id &&
            state.model.modelId === model.id;
          const ref = `${provider.id}/${model.id}`;
          const enabled =
            provider.builtin || listOf("models.enabled").includes(ref);
          const favorite = listOf("models.favorites").includes(ref);
          return (
            <li key={model.id}>
              <div
                className={`flex items-center gap-2 px-3 py-1.5 text-xs ${current ? "bg-emerald-50 dark:bg-emerald-950" : ""}`}
              >
                <button
                  type="button"
                  aria-label={
                    favorite ? "Remove from favorites" : "Add to favorites"
                  }
                  aria-pressed={favorite}
                  title={favorite ? "Favorite" : "Add to favorites"}
                  onClick={() => toggle("models.favorites", ref)}
                  className={
                    favorite
                      ? "text-amber-500"
                      : "text-muted-foreground hover:text-foreground"
                  }
                >
                  {favorite ? "★" : "☆"}
                </button>
                <span className="min-w-0 flex-1 truncate">
                  {model.name}
                  <span className="ml-2 font-mono text-muted-foreground">
                    {model.id}
                  </span>
                </span>
                <span className="shrink-0 text-muted-foreground">
                  {[
                    model.reasoning ? "thinks" : undefined,
                    model.images ? "images" : undefined,
                    model.contextWindow === undefined
                      ? undefined
                      : `${Math.round(model.contextWindow / 1000)}k`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                <Switch
                  size="sm"
                  aria-label="Show in the model picker"
                  title="Show in the model picker"
                  checked={enabled}
                  onCheckedChange={() => toggle("models.enabled", ref)}
                />
                <button
                  type="button"
                  disabled={current}
                  onClick={() =>
                    void run("PUT", "/api/model", {
                      provider: provider.id,
                      modelId: model.id,
                    })
                  }
                  className="rounded px-1.5 py-0.5 text-muted-foreground hover:bg-muted disabled:text-emerald-700 dark:disabled:text-emerald-300"
                >
                  {current ? "In use" : "Use"}
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const STATUS_TEXT: Record<LoginState["status"], string> = {
  running: "Signing in",
  done: "Connected",
  failed: "Sign-in failed",
  cancelled: "Sign-in cancelled",
};

function LoginCard({
  login,
  provider,
  run,
}: {
  login: LoginState;
  provider: ProviderInfo | undefined;
  run: Run;
}) {
  const running = login.status === "running";
  return (
    <div
      role="status"
      className="flex flex-col gap-2 rounded-md border border-border bg-white px-3 py-3"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="font-medium">
          {STATUS_TEXT[login.status]}: {provider?.name ?? login.provider}
        </p>
        <button
          type="button"
          onClick={() =>
            void (running
              ? run("POST", `/api/logins/${login.id}/cancel`)
              : run("DELETE", `/api/logins/${login.id}`))
          }
          className={BUTTON}
        >
          {running ? "Cancel" : "Dismiss"}
        </button>
      </div>
      {running && login.authUrl !== undefined ? (
        <div className="flex flex-col gap-1 text-xs">
          <a
            href={login.authUrl.url}
            target="_blank"
            rel="noreferrer noopener"
            className="w-fit rounded-md bg-primary px-3 py-1.5 font-medium text-primary-foreground"
          >
            Open the sign-in page
          </a>
          {login.authUrl.instructions !== undefined ? (
            <p className="text-muted-foreground">
              {login.authUrl.instructions}
            </p>
          ) : null}
        </div>
      ) : null}
      {running && login.deviceCode !== undefined ? (
        <div className="flex flex-col gap-1 text-xs">
          <p>
            Open{" "}
            <a
              href={login.deviceCode.verificationUri}
              target="_blank"
              rel="noreferrer noopener"
              className="underline"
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
          className="w-fit text-xs underline"
        >
          {link.label ?? link.url}
        </a>
      ))}
      {running && login.prompt !== undefined ? (
        <PromptForm key={login.prompt.id} login={login} run={run} />
      ) : null}
      {login.status === "failed" && login.error !== undefined ? (
        <p className="text-xs text-destructive">{login.error}</p>
      ) : null}
      {login.status === "done" ? (
        <p className="text-xs text-muted-foreground">
          Choose one of its models below to answer with it.
        </p>
      ) : null}
    </div>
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
            <button
              key={option.id}
              type="button"
              title={option.description}
              onClick={() => void answer(option.id)}
              className={BUTTON}
            >
              {option.label}
            </button>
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
        <input
          id={`prompt-${prompt.id}`}
          type={prompt.kind === "secret" ? "password" : "text"}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder={prompt.placeholder}
          autoComplete="off"
          spellCheck={false}
          className="min-w-0 flex-1 rounded-md border border-border bg-transparent px-2 py-1 font-mono outline-none focus:border-ring"
        />
        <button type="submit" className={BUTTON}>
          Send
        </button>
      </div>
    </form>
  );
}
