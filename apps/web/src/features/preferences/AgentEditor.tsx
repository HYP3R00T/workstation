// The agent editor: one agent as a form (required fields first, optional ones folded) or as its raw file, with a toggle
// between them. Both edit the same text, so nothing is lost on the way: fields the form does not know are kept as they
// are, and a file the form cannot read stays in the file view with the reason. Saving writes `~/.agents/agents/<name>.md`
// through the page. The file format is in docs/discovery/agents-registry-and-modes.md, section 2.
import type {
  ProviderState,
  SkillCatalog,
  ToolCatalog,
} from "@workstation/protocol";
import { ProjectColor } from "@workstation/protocol";
import {
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  GlyphChoice,
  Hint,
  IconButton,
  InfoTip,
  Input,
  PickerGroup,
  Textarea,
  ToggleGroup,
  ToggleGroupItem,
} from "@workstation/ui";
import { cn } from "cn";
import {
  ChevronRightIcon,
  FileCodeIcon,
  SlidersHorizontalIcon,
  Undo2Icon,
  XIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { AgentFace } from "@/features/agents/AgentFace.tsx";
import { useProjectColor } from "@/features/conversations/ProjectIcon.tsx";
import { AVATAR_SEEDS, Avatar } from "@/features/coordinator/Avatar.tsx";
import { ModelSelect } from "@/features/models/ModelSelect.tsx";

/** What the form edits. Empty strings and `undefined` lists are "not set": left out of the file. */
export type AgentForm = {
  name: string;
  description: string;
  instructions: string;
  tools: string[] | undefined;
  model: string;
  skills: string[] | undefined;
  mode: "" | "be" | "ask";
  tone: string;
  avatar: string;
  color: string;
  maxTurns: string;
  /** Tools it never has, whatever is switched on. */
  disallowedTools: string[] | undefined;
  /** Tools switched on for it without a switch. */
  on: string[] | undefined;
  /** Who its prompt lists: empty (none), `all`, or names separated by commas. */
  agents: string;
  /** The profile its children run as. */
  workers: string;
  /** A coding agent on this machine that does its work. */
  runsOn: string;
  /** Lines of the frontmatter the form has no field for, kept as written. */
  extra: [string, string][];
};

const KNOWN = [
  "name",
  "description",
  "tools",
  "model",
  "skills",
  "mode",
  "tone",
  "avatar",
  "color",
  "maxTurns",
  "disallowedTools",
  "on",
  "agents",
  "workers",
  "runs_on",
];

export const NEW_AGENT: AgentForm = {
  name: "new-agent",
  description: "",
  instructions: "You are ...",
  tools: undefined,
  model: "",
  skills: undefined,
  mode: "",
  tone: "",
  avatar: "",
  color: "",
  maxTurns: "",
  disallowedTools: undefined,
  on: undefined,
  agents: "",
  workers: "",
  runsOn: "",
  extra: [],
};

const list = (value: string): string[] | undefined => {
  const items = value
    .replace(/^\[|\]$/g, "")
    .split(/\s*,\s*/)
    .map((item) => item.trim().replace(/^["']|["']$/g, ""))
    .filter((item) => item !== "");
  return items.length === 0 ? undefined : items;
};

/** The form from a file's text; a string says why it cannot be read. */
export function parseAgent(text: string): AgentForm | string {
  const match = /^﻿?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  if (match === null)
    return "The file must start with a --- frontmatter block.";
  const fields = new Map<string, string>();
  const extra: [string, string][] = [];
  for (const line of (match[1] ?? "").split(/\r?\n/)) {
    const field = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (field === null) {
      if (line.trim() !== "" && extra.length > 0 && /^\s/.test(line)) {
        const last = extra[extra.length - 1];
        if (last !== undefined) last[1] += `\n${line}`;
      } else if (line.trim() !== "")
        return `This line is not a "key: value": ${line.trim()}`;
      continue;
    }
    const key = field[1] ?? "";
    const value = field[2] ?? "";
    if (KNOWN.includes(key)) fields.set(key, value.trim());
    else extra.push([key, value]);
  }
  const mode = fields.get("mode")?.toLowerCase();
  return {
    name: fields.get("name") ?? "",
    description: fields.get("description") ?? "",
    instructions: text
      .slice(match[0].length)
      .replace(/^\r?\n/, "")
      .trimEnd(),
    tools: list(fields.get("tools") ?? ""),
    model: fields.get("model") ?? "",
    skills: list(fields.get("skills") ?? ""),
    mode: mode === "be" || mode === "ask" ? mode : "",
    tone: fields.get("tone") ?? "",
    avatar: fields.get("avatar") ?? "",
    color: fields.get("color") ?? "",
    maxTurns: fields.get("maxTurns") ?? "",
    disallowedTools: list(fields.get("disallowedTools") ?? ""),
    on: list(fields.get("on") ?? ""),
    agents: (list(fields.get("agents") ?? "") ?? []).join(", "),
    workers: fields.get("workers") ?? "",
    runsOn: fields.get("runs_on") ?? "",
    extra,
  };
}

/** The file's text from the form: only what is set is written. */
export function agentFile(form: AgentForm): string {
  const line = (key: string, value: string | undefined) =>
    value === undefined || value.trim() === ""
      ? []
      : [`${key}: ${value.replace(/\s*\r?\n\s*/g, " ").trim()}`];
  return [
    "---",
    `name: ${form.name.trim()}`,
    `description: ${form.description.replace(/\s*\r?\n\s*/g, " ").trim()}`,
    ...line("tools", form.tools?.join(", ")),
    ...line("model", form.model),
    ...line("skills", form.skills?.join(", ")),
    ...line("mode", form.mode),
    ...line("tone", form.tone),
    ...line("avatar", form.avatar),
    ...line("color", form.color),
    ...line("maxTurns", form.maxTurns),
    ...line("disallowedTools", form.disallowedTools?.join(", ")),
    ...line("on", form.on?.join(", ")),
    ...line("agents", form.agents),
    ...line("workers", form.workers),
    ...line("runs_on", form.runsOn),
    ...form.extra.map(([key, value]) => `${key}: ${value}`),
    "---",
    "",
    form.instructions.trim(),
    "",
  ].join("\n");
}

const NAME = /^[a-z0-9][a-z0-9._-]{0,63}$/i;
const TONES = ["concise", "friendly", "formal"];

export function AgentEditor({
  start,
  existing,
  providers,
  onSave,
  onClose,
}: {
  start: AgentForm;
  /** The providers, for the model choices. */
  providers: ProviderState | undefined;
  /** The agent's name when it is being edited rather than created. */
  existing: string | undefined;
  onSave: (name: string, text: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const [view, setView] = useState<"form" | "file">("form");
  const [form, setForm] = useState(start);
  const [text, setText] = useState(() => agentFile(start));
  const [problem, setProblem] = useState<string>();
  const [tools, setTools] = useState<ToolCatalog>();
  const [skills, setSkills] = useState<SkillCatalog>();

  useEffect(() => {
    void fetch("/api/tools")
      .then((response) => (response.ok ? response.json() : undefined))
      .then((body: ToolCatalog | undefined) => setTools(body))
      .catch(() => undefined);
    void fetch("/api/skills")
      .then((response) => (response.ok ? response.json() : undefined))
      .then((body: SkillCatalog | undefined) => setSkills(body))
      .catch(() => undefined);
  }, []);

  const set = (patch: Partial<AgentForm>) => setForm({ ...form, ...patch });
  const switchTo = (next: "form" | "file") => {
    if (next === view) return;
    if (next === "file") {
      setText(agentFile(form));
      setProblem(undefined);
      setView("file");
      return;
    }
    const parsed = parseAgent(text);
    if (typeof parsed === "string") return setProblem(parsed);
    setProblem(undefined);
    setForm(parsed);
    setView("form");
  };
  const nameProblem =
    form.name.trim() === ""
      ? "Required."
      : NAME.test(form.name.trim())
        ? undefined
        : "Use letters, digits, . _ and -.";
  const save = async () => {
    let current = form;
    if (view === "file") {
      const parsed = parseAgent(text);
      if (typeof parsed === "string") return setProblem(parsed);
      current = parsed;
    }
    const name = current.name.trim();
    if (!NAME.test(name))
      return setProblem("Give it a name: letters, digits, . _ and -.");
    if (current.description.trim() === "")
      return setProblem(
        "Give it a description: the model reads it to choose the agent.",
      );
    setProblem(undefined);
    if (!(await onSave(name, view === "file" ? text : agentFile(current))))
      return;
    onClose();
  };

  const toolGroups = (tools?.groups ?? [])
    .filter((group) => group.scope === undefined)
    .map((group) => ({
      title: group.name,
      items: group.tools.map((tool) => ({
        value: tool.name,
        label: tool.label,
      })),
    }));
  const toolNames = new Set(
    tools?.groups.flatMap((group) => group.tools.map((tool) => tool.name)),
  );
  return (
    <section aria-label="Edit agent" className="flex flex-col gap-4 py-2">
      <div className="flex h-9 items-center gap-2 px-2">
        <IconButton label="Discard changes" onClick={onClose}>
          <Undo2Icon />
        </IconButton>
        <AgentFace
          agent={{
            name: form.name || "agent",
            avatar: form.avatar || undefined,
            color: form.color || undefined,
          }}
          className="size-6"
        />
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">
          {existing ?? "New agent"}
        </h2>
        {form.name.trim() === "" ? null : (
          <span className="rounded-md bg-amber-500/10 px-2 py-0.5 font-mono text-xs text-amber-700 dark:text-amber-300">
            #{form.name.trim()}
          </span>
        )}
        <ToggleGroup
          variant="segmented"
          aria-label="Editor view"
          value={[view]}
          onValueChange={(next) => {
            if (next[0] !== undefined) switchTo(next[0]);
          }}
        >
          {[
            { value: "form", label: "Form", icon: <SlidersHorizontalIcon /> },
            { value: "file", label: "Raw file", icon: <FileCodeIcon /> },
          ].map((option) => (
            <Hint
              key={option.value}
              label={option.label}
              render={
                <ToggleGroupItem
                  value={option.value}
                  aria-label={option.label}
                />
              }
            >
              {option.icon}
            </Hint>
          ))}
        </ToggleGroup>
        <Button size="sm" onClick={() => void save()}>
          Save
        </Button>
      </div>
      {problem === undefined ? null : (
        <p role="alert" className="px-2 text-xs text-destructive">
          {problem}
        </p>
      )}
      {view === "file" ? (
        <textarea
          aria-label="Agent file"
          className="mx-2 min-h-96 w-auto rounded-md bg-muted/40 p-3 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
          spellCheck={false}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-8 gap-y-5 px-2 max-[1100px]:grid-cols-1">
          <Field
            label="Name"
            tag="Required"
            hint="The file is saved as ~/.agents/agents/<name>.md, and #name starts the agent."
            problem={existing === undefined ? nameProblem : undefined}
          >
            <Input
              value={form.name}
              disabled={existing !== undefined}
              onChange={(event) => set({ name: event.target.value })}
            />
          </Field>
          <Field
            label="Description"
            tag="Required"
            hint="One line. The model reads it to choose this agent."
          >
            <Input
              value={form.description}
              placeholder="What it does and when to use it"
              onChange={(event) => set({ description: event.target.value })}
            />
          </Field>
          <Field
            label="Instructions"
            tag="Required"
            hint="What the agent is told: who it is, how it works."
            wide
          >
            <Textarea
              value={form.instructions}
              rows={10}
              className="font-mono text-xs md:text-xs"
              onChange={(event) => set({ instructions: event.target.value })}
            />
          </Field>
          <Field
            label="Tools"
            tag="Optional"
            hint="Leave all off to give it the tools of the conversation it runs in. It can only use tools that are on."
            wide
          >
            <Chips
              groups={toolGroups}
              value={form.tools}
              onChange={(next) => set({ tools: next })}
              foreign={(form.tools ?? []).filter(
                (name) => !toolNames.has(name),
              )}
              label="Tools"
            />
          </Field>
          <Collapsible className="col-span-full" defaultOpen={false}>
            <CollapsibleTrigger className="group/trigger flex h-8 items-center gap-2 rounded-md text-sm font-semibold text-foreground/80">
              <ChevronRightIcon className="size-3.5 text-muted-foreground transition-transform group-data-[panel-open]/trigger:rotate-90" />
              Optional settings
              <span className="text-xs font-normal text-muted-foreground">
                model, mode, tone, face, skills, turns, tool limits, who it
                starts
              </span>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-8 gap-y-5 pt-3 max-[1100px]:grid-cols-1">
                <Field
                  label="Mode"
                  tag="Optional"
                  hint="Default: #name makes the conversation this agent, and delegation runs it as a subagent."
                >
                  <ToggleGroup
                    variant="segmented"
                    aria-label="Mode"
                    value={[form.mode]}
                    onValueChange={(next) => {
                      const mode = next[0];
                      if (mode !== undefined) set({ mode });
                    }}
                  >
                    {[
                      {
                        value: "",
                        label: "Default",
                        hint: "Follows who starts it",
                      },
                      {
                        value: "be",
                        label: "Be",
                        hint: "#name makes the conversation this agent",
                      },
                      {
                        value: "ask",
                        label: "Ask",
                        hint: "Always runs as a subagent that reports back",
                      },
                    ].map((option) => (
                      <Hint
                        key={option.value}
                        label={option.hint}
                        render={<ToggleGroupItem value={option.value} />}
                      >
                        {option.label}
                      </Hint>
                    ))}
                  </ToggleGroup>
                </Field>
                <Field
                  label="Model"
                  tag="Optional"
                  hint="Only models in your picker, from providers you're signed in to. Empty: the same as the conversation."
                >
                  <ModelSelect
                    label="Model"
                    state={providers}
                    value={form.model}
                    none="Same as the conversation"
                    onChange={(model) => set({ model: model ?? "" })}
                  />
                </Field>
                <Field
                  label="Tone"
                  tag="Optional"
                  hint="How it speaks. Pick one or write your own."
                >
                  <div className="flex items-center gap-2">
                    <ToggleGroup
                      variant="segmented"
                      aria-label="Tone"
                      value={[form.tone]}
                      onValueChange={(next) => {
                        const tone = next[0];
                        if (tone !== undefined) set({ tone });
                      }}
                    >
                      {TONES.map((tone) => ({
                        value: tone,
                        label: `${tone[0]?.toUpperCase() ?? ""}${tone.slice(1)}`,
                      })).map((option) => (
                        <ToggleGroupItem
                          key={option.value}
                          value={option.value}
                        >
                          {option.label}
                        </ToggleGroupItem>
                      ))}
                    </ToggleGroup>
                    <Input
                      aria-label="Tone in your own words"
                      value={form.tone}
                      placeholder="Or your own"
                      onChange={(event) => set({ tone: event.target.value })}
                    />
                  </div>
                </Field>
                <Field
                  label="Never has"
                  tag="Optional"
                  hint="Tools it never gets, even where they are switched on. Default: none."
                  wide
                >
                  <Chips
                    groups={toolGroups}
                    value={form.disallowedTools}
                    onChange={(next) => set({ disallowedTools: next })}
                    foreign={(form.disallowedTools ?? []).filter(
                      (name) => !toolNames.has(name),
                    )}
                    label="Never has"
                  />
                </Field>
                <Field
                  label="On by default"
                  tag="Optional"
                  hint="Tools that are on for it without a switch, where they can run. Default: none."
                  wide
                >
                  <Chips
                    groups={toolGroups}
                    value={form.on}
                    onChange={(next) => set({ on: next })}
                    foreign={(form.on ?? []).filter(
                      (name) => !toolNames.has(name),
                    )}
                    label="On by default"
                  />
                </Field>
                <Field
                  label="Lists agents"
                  tag="Optional"
                  hint="Which agents its prompt lists to choose from: all, or names separated by commas. Default: none; it can still start one by a name it is given."
                >
                  <Input
                    value={form.agents}
                    placeholder="None"
                    onChange={(event) => set({ agents: event.target.value })}
                  />
                </Field>
                <Field
                  label="Workers run as"
                  tag="Optional"
                  hint="The profile the agents it starts run as, such as worker. Read only when this file replaces Athena or the coordinator."
                >
                  <Input
                    value={form.workers}
                    placeholder="The same as itself"
                    onChange={(event) => set({ workers: event.target.value })}
                  />
                </Field>
                <Field
                  label="Runs on"
                  tag="Optional"
                  hint="A coding agent on this machine that does its work when it runs as a child: claude-code, codex or antigravity. Its instructions go before the task."
                >
                  <Input
                    value={form.runsOn}
                    placeholder="A model, as usual"
                    onChange={(event) => set({ runsOn: event.target.value })}
                  />
                </Field>
                <Field
                  label="Max turns"
                  tag="Optional"
                  hint="A limit for runs as a subagent. Default: none."
                >
                  <Input
                    inputMode="numeric"
                    value={form.maxTurns}
                    placeholder="No limit"
                    onChange={(event) =>
                      set({ maxTurns: event.target.value.replace(/\D/g, "") })
                    }
                  />
                </Field>
                <Field
                  label="Face"
                  tag="Optional"
                  hint="Default: a face drawn from its name."
                  wide
                >
                  <PickerGroup
                    label="Face"
                    value={form.avatar === "" ? form.name : form.avatar}
                    onChange={(next) => set({ avatar: next })}
                  >
                    {AVATAR_SEEDS.map((seed) => (
                      <GlyphChoice
                        key={seed}
                        value={seed}
                        name={seed}
                        chosen={(form.avatar || form.name) === seed}
                        large
                      >
                        <Avatar
                          avatar={seed}
                          color={
                            ProjectColor.safeParse(form.color).success
                              ? (form.color as ProjectColor)
                              : "default"
                          }
                          className="size-9"
                        />
                      </GlyphChoice>
                    ))}
                  </PickerGroup>
                </Field>
                <Field
                  label="Colour"
                  tag="Optional"
                  hint="Shown in the conversation header. Default: none."
                  wide
                >
                  <PickerGroup
                    label="Colour"
                    value={form.color === "" ? "default" : form.color}
                    onChange={(next) =>
                      set({ color: next === "default" ? "" : next })
                    }
                  >
                    {ProjectColor.options.map((color) => (
                      <Swatch
                        key={color}
                        color={color}
                        chosen={(form.color || "default") === color}
                      />
                    ))}
                  </PickerGroup>
                </Field>
                <Field
                  label="Skills"
                  tag="Optional"
                  hint="Skills loaded when the agent starts. Default: none."
                  wide
                >
                  <Chips
                    groups={[
                      {
                        title: "Skills",
                        items: (skills?.skills ?? [])
                          .filter((skill) => skill.status === "ok")
                          .map((skill) => ({
                            value: skill.name,
                            label: skill.name,
                          })),
                      },
                    ]}
                    value={form.skills}
                    onChange={(next) => set({ skills: next })}
                    foreign={[]}
                    label="Skills"
                  />
                </Field>
              </div>
            </CollapsibleContent>
          </Collapsible>
        </div>
      )}
    </section>
  );
}

function Swatch({ color, chosen }: { color: ProjectColor; chosen: boolean }) {
  const shade = useProjectColor(color);
  return (
    <GlyphChoice value={color} name={color} chosen={chosen} round>
      <span
        className="size-5 rounded-full border border-foreground/20"
        style={shade === undefined ? undefined : { backgroundColor: shade }}
      />
    </GlyphChoice>
  );
}

function Field({
  label,
  tag,
  hint,
  problem,
  wide = false,
  children,
}: {
  label: string;
  tag: "Required" | "Optional";
  hint: string;
  problem?: string | undefined;
  wide?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("flex flex-col gap-1.5", wide && "col-span-full")}>
      <div className="flex items-center gap-1.5">
        <span className="text-sm font-medium">{label}</span>
        <InfoTip label={`About ${label}`}>{hint}</InfoTip>
        <span
          className={cn(
            "text-xs",
            tag === "Required" ? "text-foreground" : "text-muted-foreground",
          )}
        >
          {tag}
        </span>
      </div>
      {children}
      {problem === undefined ? null : (
        <p className="text-xs text-destructive">{problem}</p>
      )}
    </div>
  );
}

/** A set of choices as chips: each toggles; names the file has that are not offered show with a remove cross. */
function Chips({
  groups,
  value,
  onChange,
  foreign,
  label,
}: {
  groups: { title: string; items: { value: string; label: string }[] }[];
  value: string[] | undefined;
  onChange: (next: string[] | undefined) => void;
  foreign: string[];
  label: string;
}) {
  const chosen = new Set(value ?? []);
  const toggle = (name: string) => {
    const next = new Set(chosen);
    if (next.has(name)) next.delete(name);
    else next.add(name);
    onChange(next.size === 0 ? undefined : [...next]);
  };
  const chip = (on: boolean) =>
    cn(
      "inline-flex h-6 items-center gap-1 rounded-full px-2.5 text-xs transition-colors",
      on
        ? "bg-primary text-primary-foreground"
        : "bg-muted/70 text-foreground/80 hover:bg-muted",
    );
  return (
    <fieldset
      aria-label={label}
      className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0"
    >
      {groups.map((group) =>
        group.items.length === 0 ? null : (
          <div key={group.title} className="flex flex-wrap items-center gap-1">
            <span className="w-20 shrink-0 text-xs text-muted-foreground">
              {group.title}
            </span>
            {group.items.map((item) => (
              <button
                key={item.value}
                type="button"
                aria-pressed={chosen.has(item.value)}
                className={chip(chosen.has(item.value))}
                onClick={() => toggle(item.value)}
              >
                {item.label}
              </button>
            ))}
          </div>
        ),
      )}
      {foreign.length === 0 ? null : (
        <div className="flex flex-wrap items-center gap-1">
          <Hint
            label={
              "Names from the file that are not tools here; Core maps Claude's Read, Grep and Glob."
            }
            render={
              <span className="w-20 shrink-0 text-xs text-muted-foreground" />
            }
          >
            Other names
          </Hint>
          {foreign.map((name) => (
            <button
              key={name}
              type="button"
              aria-label={`Remove ${name}`}
              className={chip(true)}
              onClick={() => toggle(name)}
            >
              {name}
              <XIcon className="size-3" />
            </button>
          ))}
        </div>
      )}
    </fieldset>
  );
}
