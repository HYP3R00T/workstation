// The New / Edit schedule dialog: the name and prompt first, then three short sections (When, Send to, If Core was off),
// each a segmented choice with its inputs in a roomy row. The When section shows the next run as Core works it out, or
// why the rule is not valid, before anything is saved.

import type {
  CreateSchedule,
  Schedule,
  Workspace,
} from "@workstation/protocol";
import {
  cn,
  DialogShell,
  IconButton,
  InfoTip,
  Input,
  Label,
  Segmented,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from "@workstation/ui";
import {
  CalendarClockIcon,
  ClockIcon,
  FilePlusIcon,
  FolderOpenIcon,
  GitPullRequestIcon,
  HistoryIcon,
  MailIcon,
  MessageSquarePlusIcon,
  MessageSquareTextIcon,
  RepeatIcon,
  SendIcon,
  SkipForwardIcon,
  SlidersHorizontalIcon,
} from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { FolderChooser } from "@/components/FolderChooser.tsx";
import { request } from "@/lib/api.ts";
import { useFormDraft } from "@/state/drafts/drafts.ts";
import {
  emptyForm,
  type FormState,
  formOf,
  friendlyTime,
  GITHUB_EVENTS,
  onEvent,
  requestOf,
  whenOf,
} from "./form.ts";

const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

type Choice = { value: string; label: string };

function Choose({
  id,
  label,
  value,
  items,
  placeholder,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  items: readonly Choice[];
  placeholder?: string;
  onChange: (value: string) => void;
}) {
  return (
    <Select
      items={items}
      value={value}
      onValueChange={(next) => {
        if (next !== null) onChange(next);
      }}
    >
      <SelectTrigger id={id} aria-label={label} className="h-10 w-full">
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function Field({
  label,
  htmlFor,
  className,
  children,
}: {
  label: string;
  htmlFor: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-2", className)}>
      <Label
        htmlFor={htmlFor}
        className="text-xs font-medium text-muted-foreground"
      >
        {label}
      </Label>
      {children}
    </div>
  );
}

/** A small heading for a group of fields. */
function Group({
  icon,
  title,
  children,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2.5">
      <h3 className="flex items-center gap-2 text-sm font-medium [&>svg]:size-4 [&>svg]:text-muted-foreground">
        {icon}
        {title}
      </h3>
      {children}
    </section>
  );
}

/** One choice out of a few, as buttons side by side; each has an icon and a short word. */
function Segments<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly {
    value: T;
    label: string;
    icon: ReactNode;
    hint?: string;
  }[];
  onChange: (value: T) => void;
}) {
  return (
    <Segmented
      label={label}
      className="w-full *:flex-1"
      value={value}
      options={options}
      onChange={onChange}
    />
  );
}

/** Core's answer for the rule as filled in so far: when it would run next, or what is wrong. */
function usePreview(form: FormState): {
  text?: string;
  problem?: string;
} {
  const when = whenOf(form);
  const key = JSON.stringify(when);
  const [state, setState] = useState<{
    key: string;
    text?: string;
    problem?: string;
  }>();
  useEffect(() => {
    // The key is the rule, so the effect runs when the rule changes and not on every render.
    const rule = JSON.parse(key) as ReturnType<typeof whenOf>;
    if ("error" in rule) return;
    let current = true;
    const timer = setTimeout(async () => {
      const answer = await request<{ nextAt?: number }>(
        "POST",
        "/api/schedules/preview",
        { when: rule },
      );
      if (!current || (!answer.ok && answer.status === 0)) return;
      if (!answer.ok) return setState({ key, problem: answer.problem });
      const { nextAt } = answer.value;
      setState({
        key,
        text:
          nextAt === undefined
            ? onEvent(rule)
              ? "Starts with the next one"
              : "It would not run."
            : `Next run ${friendlyTime(nextAt, Date.now())} (${new Date(nextAt).toLocaleDateString()})`,
      });
    }, 300);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [key]);
  // Nothing chosen yet is not a mistake; Create says what is missing.
  if (form.kind === "file" && form.folder === "") return {};
  if (form.kind === "github" && form.projectId === "") return {};
  if ("error" in when) return { problem: when.error };
  return state?.key === key ? state : {};
}

export function ScheduleDialog({
  open,
  schedule,
  workspace,
  onClose,
  onSave,
}: {
  open: boolean;
  schedule?: Schedule;
  workspace: Workspace | undefined;
  onClose: () => void;
  onSave: (input: CreateSchedule) => Promise<string | undefined>;
}) {
  const [start] = useState<FormState>(() =>
    schedule === undefined
      ? emptyForm(Date.now(), zone())
      : formOf(schedule, zone()),
  );
  // Closed by accident, it opens as it was left; Cancel starts over.
  const [form, setForm, drop] = useFormDraft(
    `schedule:${schedule?.id ?? ""}`,
    start,
    schedule === undefined ? "" : JSON.stringify(start),
  );
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const set = (patch: Partial<FormState>) =>
    setForm((current) => ({ ...current, ...patch }));
  const preview = usePreview(form);
  const conversations: Choice[] = (workspace?.conversations ?? [])
    .filter((item) => item.coordinatorOf === undefined)
    .map((item) => ({ value: String(item.id), label: item.title }));
  const sections: Choice[] = [
    { value: "", label: "No project" },
    ...(workspace?.sections ?? []).map((item) => ({
      value: item.id,
      label: `${workspace?.projects.find((p) => p.id === item.projectId)?.name ?? ""} / ${item.name}`,
    })),
  ];
  const submit = async () => {
    const request = requestOf(form);
    if ("error" in request) return setProblem(request.error);
    setBusy(true);
    const refused = await onSave(request);
    if (refused === undefined) drop();
    setProblem(refused);
    setBusy(false);
  };
  return (
    <DialogShell
      open={open}
      onClose={onClose}
      onCancel={() => {
        drop();
        onClose();
      }}
      size="xl"
      title={schedule === undefined ? "New schedule" : "Edit schedule"}
      submitLabel={schedule === undefined ? "Create" : "Save"}
      busy={busy}
      submitDisabled={form.prompt.trim() === ""}
      {...(problem === undefined ? {} : { error: problem })}
      onSubmit={submit}
    >
      <div className="flex flex-col gap-3">
        <Field label="Name" htmlFor="schedule-title">
          <Input
            id="schedule-title"
            value={form.title}
            placeholder="Optional"
            onChange={(event) => set({ title: event.target.value })}
          />
        </Field>
        <Field label="Prompt" htmlFor="schedule-prompt">
          <Textarea
            id="schedule-prompt"
            rows={5}
            className="min-h-28 resize-y p-3 text-sm leading-relaxed"
            value={form.prompt}
            placeholder="Sent exactly as typed. $skill and #agent work here too."
            onChange={(event) => set({ prompt: event.target.value })}
          />
        </Field>
      </div>

      <Group icon={<ClockIcon />} title="When">
        <Segments
          label="When"
          value={form.kind}
          options={[
            { value: "every", label: "Repeat", icon: <RepeatIcon /> },
            {
              value: "cron",
              label: "Cron",
              icon: <SlidersHorizontalIcon />,
              hint: "A cron rule",
            },
            { value: "once", label: "Once", icon: <CalendarClockIcon /> },
            {
              value: "file",
              label: "New file",
              icon: <FilePlusIcon />,
              hint: "When a file appears in a folder",
            },
            {
              value: "github",
              label: "GitHub",
              icon: <GitPullRequestIcon />,
              hint: "When something is new on GitHub",
            },
            {
              value: "mail",
              label: "Mail",
              icon: <MailIcon />,
              hint: "When mail comes to your Gmail",
            },
          ]}
          onChange={(kind) => set({ kind })}
        />
        {form.kind === "once" ? (
          <Field label="Date and time" htmlFor="schedule-at">
            <Input
              id="schedule-at"
              type="datetime-local"
              className="h-10"
              value={form.at}
              onChange={(event) => set({ at: event.target.value })}
            />
          </Field>
        ) : null}
        {form.kind === "every" ? (
          <div className="grid grid-cols-[8rem_1fr] gap-4">
            <Field label="Every" htmlFor="schedule-amount">
              <Input
                id="schedule-amount"
                inputMode="numeric"
                className="h-10"
                value={form.amount}
                onChange={(event) => set({ amount: event.target.value })}
              />
            </Field>
            <Field label="Unit" htmlFor="schedule-unit">
              <Choose
                id="schedule-unit"
                label="Unit"
                value={form.unit}
                items={[
                  { value: "minutes", label: "Minutes" },
                  { value: "hours", label: "Hours" },
                ]}
                onChange={(unit) => set({ unit: unit as FormState["unit"] })}
              />
            </Field>
          </div>
        ) : null}
        {form.kind === "cron" ? (
          <div className="grid grid-cols-[1fr_14rem] gap-4">
            <Field
              label="Minute, hour, day, month, weekday"
              htmlFor="schedule-cron"
            >
              <Input
                id="schedule-cron"
                className="h-10 font-mono"
                value={form.cron}
                onChange={(event) => set({ cron: event.target.value })}
              />
            </Field>
            <Field label="Time zone" htmlFor="schedule-zone">
              <Input
                id="schedule-zone"
                className="h-10"
                value={form.timezone}
                onChange={(event) => set({ timezone: event.target.value })}
              />
            </Field>
          </div>
        ) : null}
        {form.kind === "file" ? (
          <div className="grid grid-cols-[1fr_auto_10rem] items-end gap-2">
            <Field label="Folder" htmlFor="schedule-folder">
              <Input
                id="schedule-folder"
                className="h-10 font-mono text-xs"
                value={form.folder}
                onChange={(event) => set({ folder: event.target.value })}
              />
            </Field>
            <IconButton
              type="button"
              label="Choose a folder"
              className="size-10"
              onClick={() => setChoosing(true)}
            >
              <FolderOpenIcon />
            </IconButton>
            <Field label="Only names like" htmlFor="schedule-match">
              <Input
                id="schedule-match"
                className="h-10 font-mono text-xs"
                value={form.match}
                placeholder="*.pdf"
                onChange={(event) => set({ match: event.target.value })}
              />
            </Field>
            <FolderChooser
              open={choosing}
              start={form.folder === "" ? undefined : form.folder}
              onChoose={([folder]) => {
                setChoosing(false);
                if (folder !== undefined) set({ folder });
              }}
              onClose={() => setChoosing(false)}
            />
          </div>
        ) : null}
        {form.kind === "github" ? (
          <div className="grid grid-cols-2 gap-4">
            <Field label="Project" htmlFor="schedule-project">
              <Choose
                id="schedule-project"
                label="Project"
                value={form.projectId}
                items={(workspace?.projects ?? []).map((item) => ({
                  value: item.id,
                  label: item.name,
                }))}
                placeholder="Choose a project"
                onChange={(projectId) => set({ projectId })}
              />
            </Field>
            <Field label="Event" htmlFor="schedule-event">
              <Choose
                id="schedule-event"
                label="Event"
                value={form.event}
                items={Object.entries(GITHUB_EVENTS).map(([value, label]) => ({
                  value,
                  label,
                }))}
                onChange={(event) =>
                  set({ event: event as FormState["event"] })
                }
              />
            </Field>
          </div>
        ) : null}
        {form.kind === "mail" ? (
          <Field label="Only mail like" htmlFor="schedule-search">
            <div className="flex items-center gap-1">
              <Input
                id="schedule-search"
                className="h-10 font-mono text-xs"
                value={form.search}
                placeholder="from:bank subject:invoice"
                onChange={(event) => set({ search: event.target.value })}
              />
              <InfoTip label="About mail">
                A search as in Gmail. It looks every 5 minutes, and each run
                costs what a message costs: say which mail matters.
              </InfoTip>
            </div>
          </Field>
        ) : null}
        <p
          role={preview.problem === undefined ? undefined : "alert"}
          className={cn(
            "flex min-h-5 items-center gap-2 text-xs [&>svg]:size-3.5",
            preview.problem === undefined
              ? "text-muted-foreground"
              : "text-destructive",
          )}
        >
          {preview.problem !== undefined ? (
            preview.problem
          ) : preview.text === undefined ? null : (
            <>
              <ClockIcon />
              {preview.text}
            </>
          )}
        </p>
      </Group>

      <Group icon={<SendIcon />} title="Send to">
        <Segments
          label="Send to"
          value={form.target}
          options={[
            {
              value: "fresh",
              label: "New conversation",
              icon: <MessageSquarePlusIcon />,
              hint: "A new conversation each run",
            },
            {
              value: "conversation",
              label: "Existing",
              icon: <MessageSquareTextIcon />,
              hint: "An existing conversation",
            },
          ]}
          onChange={(target) => set({ target })}
        />
        {form.target === "conversation" ? (
          <Field label="Conversation" htmlFor="schedule-conversation">
            <Choose
              id="schedule-conversation"
              label="Conversation"
              value={form.conversationId}
              items={conversations}
              placeholder="Choose a conversation"
              onChange={(conversationId) => set({ conversationId })}
            />
          </Field>
        ) : (
          <Field label="Project and section" htmlFor="schedule-section">
            <Choose
              id="schedule-section"
              label="Project and section"
              value={form.sectionId}
              items={sections}
              onChange={(sectionId) => set({ sectionId })}
            />
          </Field>
        )}
      </Group>

      {form.kind === "once" ? null : (
        <Group icon={<HistoryIcon />} title="If Core was off">
          <Segments
            label="If Core was off when it was due"
            value={form.missed}
            options={[
              {
                value: "run",
                label: "Run once",
                icon: <HistoryIcon />,
                hint: "Run once when Core starts",
              },
              {
                value: "skip",
                label: "Skip",
                icon: <SkipForwardIcon />,
                hint: "Wait for the next time",
              },
            ]}
            onChange={(missed) => set({ missed })}
          />
        </Group>
      )}
    </DialogShell>
  );
}
