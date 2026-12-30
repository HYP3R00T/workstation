// The New / Edit schedule dialog: the name and prompt first, then three short sections (When, Ends, Send to, If Core was off),
// each a segmented choice with its inputs in a roomy row. The When section shows the next run as Core works it out, or
// why the rule is not valid, before anything is saved.

import type { Schedule, Workspace } from "@workstation/protocol";
import {
  cn,
  DialogShell,
  IconButton,
  InfoTip,
  Input,
  Label,
  Switch,
  Textarea,
} from "@workstation/ui";
import {
  BellOffIcon,
  CalendarClockIcon,
  CalendarOffIcon,
  ClockIcon,
  FilePlusIcon,
  FlagIcon,
  FolderOpenIcon,
  GitPullRequestIcon,
  HistoryIcon,
  InfinityIcon,
  ListOrderedIcon,
  MailIcon,
  MessageSquarePlusIcon,
  MessageSquareTextIcon,
  RepeatIcon,
  SendIcon,
  SkipForwardIcon,
  SlidersHorizontalIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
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
  type ScheduleRequest,
  whenOf,
} from "./form.ts";
import { type Choice, Choose, Field, Group, Segments } from "./form-parts.tsx";

const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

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
  agent,
  workspace,
  onClose,
  onSave,
}: {
  open: boolean;
  schedule?: Schedule;
  /** The agent it is for: it then starts that one, which reports to Athena, so there is no place to choose. */
  agent?: string;
  workspace: Workspace | undefined;
  onClose: () => void;
  onSave: (input: ScheduleRequest) => Promise<string | undefined>;
}) {
  const [start] = useState<FormState>(() =>
    schedule === undefined
      ? emptyForm(Date.now(), zone())
      : formOf(schedule, zone()),
  );
  // Closed by accident, it opens as it was left; Cancel starts over.
  const [form, setForm, drop] = useFormDraft(
    `schedule:${schedule?.id ?? (agent === undefined ? "" : `agent:${agent}`)}`,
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
      title={
        agent !== undefined
          ? `Schedule of ${agent}`
          : schedule === undefined
            ? "New schedule"
            : "Edit schedule"
      }
      submitLabel={
        schedule !== undefined
          ? "Save"
          : agent === undefined
            ? "Create"
            : "Start"
      }
      busy={busy}
      submitDisabled={form.prompt.trim() === ""}
      {...(problem === undefined ? {} : { error: problem })}
      onSubmit={submit}
    >
      <div className="flex flex-col gap-3">
        {agent !== undefined ? (
          <p className="text-sm text-muted-foreground">
            It works by itself, with only the tools and services its file names,
            and remembers what it saw before. What it finds goes to{" "}
            {workspace?.profile.name ?? "Athena"}, who tells you what matters.
          </p>
        ) : (
          <Field label="Name" htmlFor="schedule-title">
            <Input
              id="schedule-title"
              value={form.title}
              placeholder="Optional"
              onChange={(event) => set({ title: event.target.value })}
            />
          </Field>
        )}
        <Field
          label={agent === undefined ? "Prompt" : "What it does each time"}
          htmlFor="schedule-prompt"
        >
          <Textarea
            id="schedule-prompt"
            rows={5}
            className="min-h-28 resize-y p-3 text-sm leading-relaxed"
            value={form.prompt}
            placeholder={
              agent === undefined
                ? "Sent exactly as typed. $skill and #agent work here too."
                : "Look through the new mail for what needs an answer."
            }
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

      {form.kind === "once" ? null : (
        <Group icon={<FlagIcon />} title="Ends">
          <Segments
            label="Ends"
            value={form.ends}
            options={[
              { value: "never", label: "Never", icon: <InfinityIcon /> },
              {
                value: "date",
                label: "On a day",
                icon: <CalendarOffIcon />,
                hint: "The last day it runs",
              },
              {
                value: "runs",
                label: "After runs",
                icon: <ListOrderedIcon />,
                hint: "After this many runs",
              },
            ]}
            onChange={(ends) => set({ ends })}
          />
          {form.ends === "date" ? (
            <Field label="Last day" htmlFor="schedule-until">
              <Input
                id="schedule-until"
                type="date"
                className="h-10"
                value={form.until}
                onChange={(event) => set({ until: event.target.value })}
              />
            </Field>
          ) : null}
          {form.ends === "runs" ? (
            <Field label="Number of runs" htmlFor="schedule-count">
              <Input
                id="schedule-count"
                inputMode="numeric"
                className="h-10"
                value={form.count}
                onChange={(event) => set({ count: event.target.value })}
              />
            </Field>
          ) : null}
        </Group>
      )}

      {agent !== undefined ? null : (
        <>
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

          <div className="flex items-center gap-2 text-sm">
            <BellOffIcon className="size-4 text-muted-foreground" />
            <Label htmlFor="schedule-quiet" className="font-medium">
              Only tell me when there is something
            </Label>
            <InfoTip label="About quiet runs">
              A run that finds nothing new is only listed here, under its
              schedule. What it finds, and every failure, reaches you.
            </InfoTip>
            <Switch
              id="schedule-quiet"
              size="sm"
              className="ml-auto"
              checked={form.quiet === true}
              onCheckedChange={(quiet) => set({ quiet })}
            />
          </div>
        </>
      )}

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
