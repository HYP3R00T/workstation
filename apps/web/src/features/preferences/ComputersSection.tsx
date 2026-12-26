// Preferences › Tools › Run on other computers: the ones heavy work can run on, over ssh, each with a check and a switch.
import type {
  AddComputer,
  Computer,
  ComputerCheck,
} from "@workstation/protocol";
import {
  Button,
  ErrorLine,
  IconButton,
  InfoTip,
  Input,
  Label,
  ListRow,
  Section,
} from "@workstation/ui";
import { PlusIcon, ServerIcon } from "lucide-react";
import { type FormEvent, type ReactNode, useId, useState } from "react";
import { request } from "@/lib/api.ts";
import { useFetched } from "@/lib/use-fetched.ts";

export function ComputersSection() {
  const { value, reload } = useFetched<Computer[]>("/api/computers");
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string>();
  const send = async (method: string, path = "", body?: unknown) => {
    const answer = await request(method, `/api/computers${path}`, body);
    setError(answer.ok ? undefined : answer.problem);
    if (answer.ok) reload();
    return answer.ok;
  };
  return (
    <div className="flex flex-col gap-8">
      <ErrorLine className="px-2">{error}</ErrorLine>
      <Section
        title="Run on other computers"
        info="Agents can run heavy commands there. Each run asks you first, except in a project you set to use it."
        actions={
          <IconButton label="Add a computer" onClick={() => setAdding(!adding)}>
            <PlusIcon />
          </IconButton>
        }
      >
        {adding ? (
          <AddForm
            onSave={async (computer) => {
              if (await send("POST", "", computer)) setAdding(false);
            }}
          />
        ) : null}
        {value?.length === 0 && !adding ? (
          <p className="px-2 text-xs text-muted-foreground">None yet.</p>
        ) : null}
        <div className="flex flex-col">
          {value?.map((computer) => (
            <ListRow
              key={computer.id}
              icon={<ServerIcon />}
              title={computer.name}
              hint={computer.to}
              label={`${computer.name} details`}
              muted={!computer.on}
              switchProps={{
                checked: computer.on,
                label: `Use ${computer.name}`,
                onChange: (on: boolean) =>
                  void send("PATCH", `/${computer.id}`, { on }),
              }}
            >
              <Details
                computer={computer}
                onRemove={() => void send("DELETE", `/${computer.id}`)}
              />
            </ListRow>
          ))}
        </div>
      </Section>
    </div>
  );
}

function Details({
  computer,
  onRemove,
}: {
  computer: Computer;
  onRemove: () => void;
}) {
  const [check, setCheck] = useState<ComputerCheck>();
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex flex-col gap-2 text-sm">
      <p className="text-xs break-all text-muted-foreground">
        {computer.address} · {computer.folder}
      </p>
      {check === undefined ? null : check.ok ? (
        <p role="status">{check.says}</p>
      ) : (
        <ErrorLine>{check.says}</ErrorLine>
      )}
      <div className="flex gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            const answer = await request<ComputerCheck>(
              "POST",
              `/api/computers/${computer.id}/check`,
            );
            setBusy(false);
            setCheck(
              answer.ok ? answer.value : { ok: false, says: answer.problem },
            );
          }}
        >
          Check
        </Button>
        <Button size="sm" variant="ghost" onClick={onRemove}>
          Remove
        </Button>
      </div>
    </div>
  );
}

function AddForm({ onSave }: { onSave: (computer: AddComputer) => void }) {
  const id = useId();
  const [form, setForm] = useState({ name: "", address: "", folder: "" });
  const field = (
    key: keyof typeof form,
    label: string,
    placeholder: string,
    info?: ReactNode,
  ) => (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-1">
        <Label htmlFor={`${id}-${key}`}>{label}</Label>
        {info === undefined ? null : (
          <InfoTip label={`About ${label}`}>{info}</InfoTip>
        )}
      </div>
      <Input
        id={`${id}-${key}`}
        value={form[key]}
        placeholder={placeholder}
        required={key !== "folder"}
        onChange={(event) => setForm({ ...form, [key]: event.target.value })}
      />
    </div>
  );
  return (
    <form
      className="flex max-w-lg flex-col gap-3 px-2 py-2"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        const { folder, ...named } = form;
        onSave(folder.trim() === "" ? named : { ...named, folder });
      }}
    >
      {field("name", "Name", "Server")}
      {field(
        "address",
        "Address",
        "user@host",
        "What you type after ssh. It must work without a password.",
      )}
      {field(
        "folder",
        "Folder there",
        "workstation-work",
        "Copies of your files go here, and stay.",
      )}
      <Button size="sm" type="submit" className="self-start">
        Add
      </Button>
    </form>
  );
}
