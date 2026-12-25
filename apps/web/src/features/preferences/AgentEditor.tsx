// The agent editor: one agent as a form (required fields first, optional ones folded) or as its raw file, with a toggle
// between them. Both edit the same text, so nothing is lost on the way: fields the form does not know are kept as they
// are, and a file the form cannot read stays in the file view with the reason. Saving writes `agents/<name>.md` in the owner's folder
// through the page. The file format is in docs/designs/agents.md

import {
  ProjectColor,
  type ProviderState,
  type SkillCatalog,
  type ToolCatalog,
} from "@workstation/protocol";
import {
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  ErrorLine,
  IconButton,
  Input,
  PickerGroup,
  Segmented,
  Textarea,
} from "@workstation/ui";
import {
  ChevronRightIcon,
  FileCodeIcon,
  SlidersHorizontalIcon,
  Undo2Icon,
} from "lucide-react";
import { useState } from "react";
import { AgentFace } from "@/components/AgentFace.tsx";
import { FacePicker } from "@/components/FacePicker.tsx";
import { ModelSelect } from "@/features/models/ModelSelect.tsx";
import { useFetched } from "@/lib/use-fetched.ts";
import { useFormDraft } from "@/state/drafts.ts";
import { useOnClaudeCode } from "@/state/mode.ts";
import { type AgentForm, agentFile, NAME, parseAgent } from "./agent-file.ts";
import { Chips, Field, Swatch } from "./editor-fields.tsx";

const TONES = ["concise", "friendly", "formal"];

type Editing = { view: "form" | "file"; form: AgentForm; text: string };

/** Where an agent's changes are kept until they are saved or discarded; a new one is told by what it is a copy of. */
export const agentDraftKey = (
  start: AgentForm,
  existing: string | undefined,
) => (existing === undefined ? `agent.new:${start.name}` : `agent:${existing}`);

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
  const [{ view, form, text }, setDraft, drop] = useFormDraft<Editing>(
    agentDraftKey(start, existing),
    { view: "form", form: start, text: agentFile(start) },
    JSON.stringify(start),
  );
  const change = (patch: Partial<Editing>) =>
    setDraft((now) => ({ ...now, ...patch }));
  const close = () => {
    drop();
    onClose();
  };
  const [problem, setProblem] = useState<string>();
  const onClaudeCode = useOnClaudeCode();
  const tools = useFetched<ToolCatalog>("/api/tools").value;
  const skills = useFetched<SkillCatalog>("/api/skills").value;

  const set = (patch: Partial<AgentForm>) =>
    change({ form: { ...form, ...patch } });
  const switchTo = (next: "form" | "file") => {
    if (next === view) return;
    if (next === "file") {
      setProblem(undefined);
      change({ view: "file", text: agentFile(form) });
      return;
    }
    const parsed = parseAgent(text);
    if (typeof parsed === "string") return setProblem(parsed);
    setProblem(undefined);
    change({ view: "form", form: parsed });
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
    close();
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
        <IconButton label="Discard changes" onClick={close}>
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
        <Segmented
          iconsOnly
          label="Editor view"
          value={view}
          options={[
            { value: "form", label: "Form", icon: <SlidersHorizontalIcon /> },
            { value: "file", label: "Raw file", icon: <FileCodeIcon /> },
          ]}
          onChange={switchTo}
        />
        <Button size="sm" onClick={() => void save()}>
          Save
        </Button>
      </div>
      <ErrorLine className="px-2">{problem}</ErrorLine>
      {view === "file" ? (
        <textarea
          aria-label="Agent file"
          className="mx-2 min-h-96 w-auto rounded-md bg-muted/40 p-3 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
          spellCheck={false}
          value={text}
          onChange={(event) => change({ text: event.target.value })}
        />
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-8 gap-y-5 px-2 max-[1100px]:grid-cols-1">
          <Field
            label="Name"
            tag="Required"
            hint="The file is agents/<name>.md in your folder, and #name starts the agent."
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
                {onClaudeCode
                  ? "model, tone, face, skills, tool limits"
                  : "model, mode, tone, face, skills, turns, tool limits, who it starts"}
              </span>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-8 gap-y-5 pt-3 max-[1100px]:grid-cols-1">
                {onClaudeCode ? null : (
                  <Field
                    label="Mode"
                    tag="Optional"
                    hint="Default: #name makes the conversation this agent, and delegation runs it as a subagent."
                  >
                    <Segmented
                      label="Mode"
                      value={form.mode}
                      options={[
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
                      ]}
                      onChange={(mode) => set({ mode })}
                    />
                  </Field>
                )}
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
                    <Segmented
                      label="Tone"
                      value={form.tone}
                      options={TONES.map((tone) => ({
                        value: tone,
                        label: `${tone[0]?.toUpperCase() ?? ""}${tone.slice(1)}`,
                      }))}
                      onChange={(tone) => set({ tone })}
                    />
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
                {onClaudeCode ? null : (
                  <>
                    <Field
                      label="Lists agents"
                      tag="Optional"
                      hint="Which agents its prompt lists to choose from: all, or names separated by commas. Default: none; it can still start one by a name it is given."
                    >
                      <Input
                        value={form.agents}
                        placeholder="None"
                        onChange={(event) =>
                          set({ agents: event.target.value })
                        }
                      />
                    </Field>
                    <Field
                      label="Workers run as"
                      tag="Optional"
                      hint="The profile the agents it starts run as, such as worker. Read only when this file replaces Athena or a project's Lead."
                    >
                      <Input
                        value={form.workers}
                        placeholder="The same as itself"
                        onChange={(event) =>
                          set({ workers: event.target.value })
                        }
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
                          set({
                            maxTurns: event.target.value.replace(/\D/g, ""),
                          })
                        }
                      />
                    </Field>
                  </>
                )}
                <Field
                  label="Face"
                  tag="Optional"
                  hint="Default: a face drawn from its name."
                  wide
                >
                  <FacePicker
                    value={form.avatar || form.name}
                    color={
                      ProjectColor.safeParse(form.color).success
                        ? (form.color as ProjectColor)
                        : "default"
                    }
                    onChange={(avatar) => set({ avatar })}
                  />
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
