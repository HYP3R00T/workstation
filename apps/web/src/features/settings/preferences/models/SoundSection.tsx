// Preferences › Models & providers › Sound and video: the engines that turn speech into text, text into speech and words into videos, each a program here, an address or a service.
import type {
  MediaEngine,
  MediaInfo,
  MediaJob,
  SaveEngine,
} from "@workstation/protocol";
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
  SettingsGroup,
  SettingsRow,
  Switch,
  Textarea,
} from "@workstation/ui";
import { AudioLinesIcon, PlusIcon } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { request } from "@/lib/api.ts";
import {
  media,
  setBuiltInSpeech,
  speechSize,
  useMedia,
} from "@/state/core/media.ts";

type Kind = SaveEngine["kind"];
const KINDS: { value: Kind; label: string }[] = [
  { value: "program", label: "A program on this computer" },
  { value: "server", label: "An address" },
  { value: "elevenlabs", label: "ElevenLabs" },
];
const JOBS: {
  id: "hears" | "speaks";
  title: string;
  price: string;
  command: string;
  info: string;
}[] = [
  {
    id: "hears",
    title: "Speech to text",
    price: "Dollars an hour",
    command:
      'whisper-cli -m ~/models/speech.bin -l "$LANGUAGE" -nt -np -f "$SOUND"',
    info: "The sound is the file $SOUND, and $LANGUAGE its language or auto. What it prints is the text.",
  },
  {
    id: "speaks",
    title: "Text to speech",
    price: "Dollars for a million letters",
    command: 'piper -m ~/models/voice.onnx -f "$OUT"',
    info: "It reads the text from its input and writes the sound to the file $OUT. $VOICE is the voice.",
  },
];
/** What can be picked; only an add-on makes videos. */
const PICKS: { id: MediaJob; title: string }[] = [
  ...JOBS,
  { id: "films", title: "Video" },
];
const EMPTY: SaveEngine = { name: "", kind: "program", hears: {} };

/** What the owner may leave out is not sent. */
const some = (value: string) =>
  value.trim() === "" ? undefined : value.trim();

export function SoundSection() {
  const value = useMedia();
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string>();
  const send = async (method: string, path: string, body?: unknown) => {
    const answer = await request<MediaInfo>(method, `/api/media/${path}`, body);
    setError(answer.ok ? undefined : answer.problem);
    if (answer.ok) media.set(answer.value);
    return answer.ok;
  };
  // Workstation's own has a row of its own.
  const own = value?.builtIn;
  const all = value?.engines ?? [];
  const engines = all.filter(({ kind }) => kind !== "built-in");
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
  const jobs = PICKS.map((job) => ({
    ...job,
    able: all.filter((engine) => engine[job.id] !== undefined),
  })).filter(({ able }) => able.length > 0);
  return (
    <div className="flex flex-col gap-8">
      <ErrorLine className="px-2">{error}</ErrorLine>
      {own === undefined ? null : (
        <Section title="Dictation">
          <SettingsGroup>
            <SettingsRow
              label="Built-in speech to text"
              htmlFor="built-in-speech"
              info="For the microphone in the message box, and recordings. English only. Gets a model once from huggingface.co (Parakeet Unified 0.6B by NVIDIA, NVIDIA Open Model License); what you say stays on this computer."
              hint={
                own.problem !== undefined ? (
                  <ErrorLine>{own.problem}</ErrorLine>
                ) : own.on ? undefined : (
                  speechSize(own)
                )
              }
            >
              <Switch
                id="built-in-speech"
                checked={own.on || own.getting !== undefined}
                onCheckedChange={async (on) =>
                  setError(await setBuiltInSpeech(on))
                }
              />
            </SettingsRow>
          </SettingsGroup>
        </Section>
      )}
      <Section
        title="Sound and video"
        info="For recordings, dictation, narration, reading aloud and video. Those that make videos come with add-ons."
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
              status={PICKS.filter(({ id }) => engine[id] !== undefined).map(
                ({ id, title }) => (
                  <Badge key={id} variant="secondary">
                    {title}
                  </Badge>
                ),
              )}
            >
              {engine.studio === undefined ? (
                <EngineForm
                  engine={engine}
                  onSave={(next) =>
                    void send("PUT", `engines/${engine.id}`, next)
                  }
                  onRemove={() => void send("DELETE", `engines/${engine.id}`)}
                />
              ) : (
                <p className="text-sm text-muted-foreground">
                  From {engine.studio}
                </p>
              )}
            </ListRow>
          ))}
        </div>
      </Section>
      {jobs.length === 0 ? null : (
        <Section title="In use">
          <SettingsGroup>
            {jobs.map(({ id, title, able }) => (
              <SettingsRow key={id} label={title}>
                <SettingSelect
                  label={title}
                  placeholder="None"
                  value={value?.using[id] ?? ""}
                  items={able.map((engine) => ({
                    value: engine.id,
                    label: engine.name,
                  }))}
                  onChange={(engine) =>
                    void send("PUT", "using", { job: id, engine })
                  }
                />
              </SettingsRow>
            ))}
          </SettingsGroup>
        </Section>
      )}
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
          speaks: engine.speaks,
        },
  );
  const { kind } = form;
  const set = (change: Partial<SaveEngine>) => setForm({ ...form, ...change });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSave({ ...form, name: some(form.name) ?? labelOf(kind) });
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
      )}
      {JOBS.map((job) => (
        <JobFields
          key={job.id}
          job={job}
          kind={kind}
          use={form[job.id]}
          onChange={(use) => set({ [job.id]: use })}
        />
      ))}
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

/** What an engine does of one job; the switch says whether it does it at all. */
function JobFields({
  job,
  kind,
  use,
  onChange,
}: {
  job: (typeof JOBS)[number];
  kind: Kind;
  use: SaveEngine["hears"];
  onChange: (use: SaveEngine["hears"]) => void;
}) {
  const id = useId();
  const labs = kind === "elevenlabs";
  const hears = job.id === "hears";
  const text = (
    key: "model" | "voice",
    label: string,
    placeholder?: string,
  ) => (
    <Field id={`${id}-${key}`} label={label}>
      <Input
        id={`${id}-${key}`}
        value={use?.[key] ?? ""}
        placeholder={placeholder}
        onChange={(event) =>
          onChange({ ...use, [key]: some(event.target.value) })
        }
      />
    </Field>
  );
  return (
    <fieldset className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <Switch
          id={id}
          size="sm"
          checked={use !== undefined}
          onCheckedChange={(on) => onChange(on ? {} : undefined)}
        />
        <Label htmlFor={id}>{job.title}</Label>
      </div>
      {use === undefined ? null : (
        <>
          {kind === "program" ? (
            <Field id={`${id}-command`} label="Command" info={job.info}>
              <Textarea
                id={`${id}-command`}
                className="font-mono text-xs"
                value={use.command ?? ""}
                placeholder={job.command}
                onChange={(event) =>
                  onChange({ ...use, command: event.target.value })
                }
              />
            </Field>
          ) : (
            text(
              "model",
              "Model",
              labs ? (hears ? "scribe_v3" : "eleven_v4") : undefined,
            )
          )}
          {hears ? null : text("voice", labs ? "Voice ID" : "Voice")}
          {kind === "program" ? null : (
            <Field
              id={`${id}-price`}
              label={job.price}
              info="Counts in Activity and toward your spending limits."
            >
              <Input
                id={`${id}-price`}
                type="number"
                min={0}
                step="any"
                value={use.price ?? ""}
                placeholder={labs ? (hears ? "0.20" : "80") : undefined}
                onChange={(event) =>
                  onChange({
                    ...use,
                    price:
                      event.target.value === ""
                        ? undefined
                        : Number(event.target.value),
                  })
                }
              />
            </Field>
          )}
        </>
      )}
    </fieldset>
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
