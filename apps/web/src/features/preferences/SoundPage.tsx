// Preferences › Sound: the engines that turn speech into text, each a program here, an address or a service.
import type { MediaEngine, MediaInfo, SaveEngine } from "@workstation/protocol";
import {
  Badge,
  Button,
  ErrorLine,
  IconButton,
  InfoTip,
  Input,
  Label,
  ListRow,
  Section,
  SettingSelect,
  Textarea,
} from "@workstation/ui";
import { AudioLinesIcon, PlusIcon } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { request } from "@/lib/api.ts";
import { useFetched } from "@/lib/use-fetched.ts";

type Kind = SaveEngine["kind"];
const KINDS: { value: Kind; label: string }[] = [
  { value: "program", label: "A program on this computer" },
  { value: "server", label: "An address" },
  { value: "elevenlabs", label: "ElevenLabs" },
];
const EMPTY: SaveEngine = { name: "", kind: "program" };

/** What the owner may leave out is not sent. */
const some = (value: string) =>
  value.trim() === "" ? undefined : value.trim();

export function SoundPage() {
  const { value, reload } = useFetched<MediaInfo>("/api/media");
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string>();
  const send = async (method: string, path: string, body?: unknown) => {
    const answer = await request(method, `/api/media/${path}`, body);
    setError(answer.ok ? undefined : answer.problem);
    reload();
    return answer.ok;
  };
  const engines = value?.engines ?? [];
  const idFor = (name: string) => {
    const slug =
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 36) || "engine";
    let id = slug;
    for (let n = 2; engines.some((one) => one.id === id); n++)
      id = `${slug}-${n}`;
    return id;
  };
  return (
    <div className="flex flex-col gap-3 py-2">
      <ErrorLine className="px-2">{error}</ErrorLine>
      <Section
        title="Speech to text"
        info="For recordings, and for dictating in the message box."
        actions={
          <IconButton label="Add an engine" onClick={() => setAdding(!adding)}>
            <PlusIcon />
          </IconButton>
        }
      >
        {adding ? (
          <EngineForm
            onSave={async (engine) => {
              if (await send("PUT", `engines/${idFor(engine.name)}`, engine))
                setAdding(false);
            }}
          />
        ) : null}
        {value !== undefined && engines.length === 0 && !adding ? (
          <p className="px-2 text-xs text-muted-foreground">None yet.</p>
        ) : null}
        <div className="flex flex-col">
          {engines.map((engine) => (
            <ListRow
              key={engine.id}
              icon={<AudioLinesIcon />}
              title={engine.name}
              label={`${engine.name} details`}
              muted={value?.using.hears !== engine.id}
              status={
                value?.using.hears === engine.id ? (
                  <Badge variant="secondary">In use</Badge>
                ) : (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      void send("PUT", "using", {
                        job: "hears",
                        engine: engine.id,
                      })
                    }
                  >
                    Use
                  </Button>
                )
              }
            >
              <EngineForm
                engine={engine}
                onSave={(next) =>
                  void send("PUT", `engines/${engine.id}`, next)
                }
                onRemove={() => void send("DELETE", `engines/${engine.id}`)}
              />
            </ListRow>
          ))}
        </div>
      </Section>
    </div>
  );
}

function EngineForm({
  engine,
  onSave,
  onRemove,
}: {
  engine?: MediaEngine;
  onSave: (engine: SaveEngine) => void;
  onRemove?: () => void;
}) {
  const id = useId();
  const [form, setForm] = useState<SaveEngine>(
    engine === undefined
      ? EMPTY
      : {
          name: engine.name,
          kind: engine.kind as Kind,
          address: engine.address,
          hears: engine.hears,
        },
  );
  const { kind, hears = {} } = form;
  const set = (change: Partial<SaveEngine>) => setForm({ ...form, ...change });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSave({ ...form, name: some(form.name) ?? labelOf(kind), hears });
  };
  return (
    <form className="flex max-w-lg flex-col gap-3 px-2 py-2" onSubmit={submit}>
      <SettingSelect
        label="Kind"
        value={kind}
        items={KINDS}
        onChange={(next) => set({ kind: next as Kind })}
      />
      <Field id={`${id}-name`} label="Name">
        <Input
          id={`${id}-name`}
          value={form.name}
          placeholder={labelOf(kind)}
          onChange={(event) => set({ name: event.target.value })}
        />
      </Field>
      {kind === "program" ? (
        <Field
          id={`${id}-command`}
          label="Command"
          info="The sound is the file $SOUND, and $LANGUAGE its language or auto. What it prints is the text."
        >
          <Textarea
            id={`${id}-command`}
            className="font-mono text-xs"
            value={hears.command ?? ""}
            placeholder={
              'whisper-cli -m ~/models/speech.bin -l "$LANGUAGE" -nt -np -f "$SOUND"'
            }
            onChange={(event) =>
              set({ hears: { ...hears, command: event.target.value } })
            }
          />
        </Field>
      ) : null}
      {kind === "server" ? (
        <Field
          id={`${id}-address`}
          label="Address"
          info="A server that speaks OpenAI's audio API, here or elsewhere."
        >
          <Input
            id={`${id}-address`}
            value={form.address ?? ""}
            placeholder="http://localhost:8080/v1"
            onChange={(event) => set({ address: some(event.target.value) })}
          />
        </Field>
      ) : null}
      {kind === "program" ? null : (
        <>
          <Field id={`${id}-key`} label="Key">
            <Input
              id={`${id}-key`}
              type="password"
              autoComplete="off"
              value={form.key ?? ""}
              placeholder={engine?.key === true ? "Saved" : undefined}
              onChange={(event) => set({ key: event.target.value })}
            />
          </Field>
          <Field id={`${id}-model`} label="Model">
            <Input
              id={`${id}-model`}
              value={hears.model ?? ""}
              placeholder={kind === "elevenlabs" ? "scribe_v3" : undefined}
              onChange={(event) =>
                set({ hears: { ...hears, model: some(event.target.value) } })
              }
            />
          </Field>
          <Field
            id={`${id}-price`}
            label="Dollars an hour"
            info="Counts in Usage and toward your spending limits."
          >
            <Input
              id={`${id}-price`}
              type="number"
              min={0}
              step="any"
              value={hears.price ?? ""}
              placeholder={kind === "elevenlabs" ? "0.20" : undefined}
              onChange={(event) =>
                set({
                  hears: {
                    ...hears,
                    price:
                      event.target.value === ""
                        ? undefined
                        : Number(event.target.value),
                  },
                })
              }
            />
          </Field>
        </>
      )}
      <div className="flex gap-2">
        <Button size="sm" type="submit">
          Save
        </Button>
        {onRemove === undefined ? null : (
          <Button size="sm" variant="ghost" onClick={onRemove}>
            Remove
          </Button>
        )}
      </div>
    </form>
  );
}

const labelOf = (kind: Kind) =>
  kind === "elevenlabs"
    ? "ElevenLabs"
    : kind === "server"
      ? "My server"
      : "My program";

function Field({
  id,
  label,
  info,
  children,
}: {
  id: string;
  label: string;
  info?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-1">
        <Label htmlFor={id}>{label}</Label>
        {info === undefined ? null : (
          <InfoTip label={`About ${label}`}>{info}</InfoTip>
        )}
      </div>
      {children}
    </div>
  );
}
