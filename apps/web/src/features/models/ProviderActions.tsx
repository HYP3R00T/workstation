// What can be done with a provider beside signing in: read its list of models again, add another account, and for one
// the owner added, add a model, say what a model can do, and remove it.
import type { ModelInfo, ProviderInfo } from "@workstation/protocol";
import { baseProvider } from "@workstation/protocol";
import { DialogShell, IconButton, Input, Label, Switch } from "@workstation/ui";
import {
  PencilIcon,
  PlusIcon,
  RefreshCwIcon,
  Trash2Icon,
  UnplugIcon,
  UserPlusIcon,
} from "lucide-react";
import { useId, useState } from "react";
import {
  ConfirmDialog,
  type ConfirmSpec,
  FormDialog,
  type FormSpec,
} from "@/components/dialogs.tsx";
import { call, request } from "@/lib/api.ts";
import type { Run } from "./model-lists.ts";
import { forgetModels } from "./model-names.ts";

/** The form for models at an address of the owner's. */
export const addProviderSpec = (added: (id: string) => void): FormSpec => ({
  title: "Add models by address",
  fields: [
    { id: "name", label: "Name", value: "", placeholder: "My computer" },
    {
      id: "address",
      label: "Address",
      value: "",
      placeholder: "http://localhost:1234/v1",
      hint: "Any server with an OpenAI-style API.",
    },
    {
      id: "key",
      label: "Key, if it needs one",
      value: "",
      secret: true,
      optional: true,
    },
  ],
  submit: "Add",
  run: async ({ name, address, key }) => {
    const answer = await request<{ id: string }>("POST", "/api/providers", {
      name,
      address,
      ...(key ? { key } : {}),
    });
    if (!answer.ok) return answer.problem;
    added(answer.value.id);
    return undefined;
  },
});

export function ProviderActions({
  provider,
  run,
  onProvider,
  onModels,
}: {
  provider: ProviderInfo;
  run: Run;
  onProvider: (id: string) => void;
  /** Its list of models changed. */
  onModels: () => void;
}) {
  const [form, setForm] = useState<FormSpec>();
  const [confirm, setConfirm] = useState<ConfirmSpec>();
  const [reading, setReading] = useState(false);
  const [found, setFound] = useState<string>();
  const path = `/api/providers/${provider.id}`;
  const changed = () => {
    forgetModels(provider.id);
    onModels();
  };
  const refresh = async () => {
    setReading(true);
    const answer = await request<{ added: number }>("POST", `${path}/refresh`);
    setReading(false);
    setFound(
      !answer.ok
        ? answer.problem
        : answer.value.added === 0
          ? "No new models"
          : `${answer.value.added} new`,
    );
    changed();
  };
  const account = (): FormSpec => ({
    title: `Another account at ${provider.name}`,
    fields: [{ id: "name", label: "Name", value: `${provider.name} (work)` }],
    submit: "Add",
    run: async ({ name }) => {
      const answer = await request<{ id: string }>("POST", `${path}/accounts`, {
        name,
      });
      if (!answer.ok) return answer.problem;
      onProvider(answer.value.id);
      return undefined;
    },
  });
  const model = (): FormSpec => ({
    title: "Add a model",
    fields: [{ id: "id", label: "Model ID", value: "" }],
    submit: "Add",
    run: async ({ id }) => {
      const problem = await call("PUT", `${path}/models`, { id });
      if (problem === undefined) changed();
      return problem;
    },
  });
  const connected = provider.connected !== undefined;
  return (
    <div className="flex items-center gap-1">
      {found === undefined ? null : (
        <span role="status" className="text-xs text-muted-foreground">
          {found}
        </span>
      )}
      {provider.connected === "api_key" ? (
        <IconButton
          label="Read its list of models again"
          disabled={reading}
          onClick={() => void refresh()}
        >
          <RefreshCwIcon className={reading ? "animate-spin" : ""} />
        </IconButton>
      ) : null}
      {provider.address !== undefined ? (
        <IconButton label="Add a model" onClick={() => setForm(model())}>
          <PlusIcon />
        </IconButton>
      ) : connected && baseProvider(provider.id) === provider.id ? (
        <IconButton
          label="Add another account"
          onClick={() => setForm(account())}
        >
          <UserPlusIcon />
        </IconButton>
      ) : null}
      {connected && provider.address === undefined ? (
        <IconButton
          danger
          label="Disconnect"
          onClick={() => void run("DELETE", `${path}/credential`)}
        >
          <UnplugIcon />
        </IconButton>
      ) : null}
      {provider.own === true ? (
        <IconButton
          danger
          label="Remove"
          onClick={() =>
            setConfirm({
              title: `Remove ${provider.name}?`,
              description: "Its key or sign-in is forgotten too.",
              confirm: "Remove",
              run: () => call("DELETE", path),
            })
          }
        >
          <Trash2Icon />
        </IconButton>
      ) : null}
      <FormDialog spec={form} onClose={() => setForm(undefined)} />
      <ConfirmDialog spec={confirm} onClose={() => setConfirm(undefined)} />
    </div>
  );
}

/** What a model at an own address can do, which its server rarely says. */
export function EditModel({
  provider,
  model,
  onSaved,
}: {
  provider: string;
  model: ModelInfo;
  onSaved: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [images, setImages] = useState(model.images);
  const [reasoning, setReasoning] = useState(model.reasoning);
  const [context, setContext] = useState(String(model.contextWindow ?? ""));
  const [problem, setProblem] = useState<string>();
  const id = useId();
  const save = async (change: object) => {
    const answer = await call("PUT", `/api/providers/${provider}/models`, {
      id: model.id,
      ...change,
    });
    setProblem(answer);
    if (answer !== undefined) return;
    setOpen(false);
    forgetModels(provider);
    onSaved();
  };
  return (
    <>
      <IconButton
        label="What it can do"
        className="text-muted-foreground"
        onClick={() => setOpen(true)}
      >
        <PencilIcon />
      </IconButton>
      <DialogShell
        open={open}
        onClose={() => setOpen(false)}
        size="sm"
        title={model.name}
        submitLabel="Save"
        {...(problem === undefined ? {} : { error: problem })}
        onSubmit={() =>
          save({ images, reasoning, contextWindow: Number(context) })
        }
      >
        <div className="flex items-center justify-between">
          <Label htmlFor={`${id}-images`}>Sees images</Label>
          <Switch
            id={`${id}-images`}
            checked={images}
            onCheckedChange={setImages}
          />
        </div>
        <div className="flex items-center justify-between">
          <Label htmlFor={`${id}-thinks`}>Thinks</Label>
          <Switch
            id={`${id}-thinks`}
            checked={reasoning}
            onCheckedChange={setReasoning}
          />
        </div>
        <div className="flex items-center justify-between gap-4">
          <Label htmlFor={`${id}-context`}>Context, in tokens</Label>
          <Input
            id={`${id}-context`}
            type="number"
            min={1000}
            required
            value={context}
            onChange={(event) => setContext(event.target.value)}
            className="w-32"
          />
        </div>
        <IconButton
          danger
          label="Take it off the list"
          className="w-fit"
          onClick={() => void save({ removed: true })}
        >
          <Trash2Icon />
        </IconButton>
      </DialogShell>
    </>
  );
}
