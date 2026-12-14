// The New / Edit schedule dialog: the name and prompt first, then three short sections (When, Send to, If Core was off),
// each a segmented choice with its inputs in a roomy row. The When section shows the next run as Core works it out, or
// why the rule is not valid, before anything is saved.
import type {
  CreateSchedule,
  Schedule,
  Workspace,
} from "@workstation/protocol";
import {
  Button,
  cn,
  Dialog,
  DialogContent,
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
  Textarea,
} from "@workstation/ui";
import {
  CalendarClockIcon,
  ClockIcon,
  HistoryIcon,
  MessageSquarePlusIcon,
  MessageSquareTextIcon,
  RepeatIcon,
  SendIcon,
  SkipForwardIcon,
  SlidersHorizontalIcon,
} from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import {
  emptyForm,
  type FormState,
  formOf,
  friendlyTime,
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
    <fieldset
      aria-label={label}
      className="m-0 grid min-w-0 gap-2 border-0 p-0"
      style={{
        gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))`,
      }}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={selected}
            title={option.hint}
            onClick={() => onChange(option.value)}
            className={cn(
              "flex h-10 items-center justify-center gap-2 rounded-lg px-3 text-sm outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 [&>svg]:size-4",
              selected
                ? "bg-primary text-primary-foreground"
                : "bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {option.icon}
            <span className="truncate">{option.label}</span>
          </button>
        );
      })}
    </fieldset>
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
      const response = await fetch("/api/schedules/preview", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ when: rule }),
      }).catch(() => undefined);
      if (!current || response === undefined) return;
      const body = (await response.json().catch(() => ({}))) as {
        nextAt?: number;
        error?: string;
      };
      if (!current) return;
      setState(
        response.ok
          ? {
              key,
              text:
                body.nextAt === undefined
                  ? "It would not run."
                  : `${friendlyTime(body.nextAt, Date.now())} (${new Date(body.nextAt).toLocaleDateString()})`,
            }
          : { key, problem: body.error ?? "That rule is not valid." },
      );
    }, 300);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [key]);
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
  const [form, setForm] = useState<FormState>(() =>
    schedule === undefined
      ? emptyForm(Date.now(), zone())
      : formOf(schedule, zone()),
  );
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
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
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const request = requestOf(form);
    if ("error" in request) return setProblem(request.error);
    setBusy(true);
    setProblem(await onSave(request));
    setBusy(false);
  };
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent className="gap-0 p-0 sm:max-w-[640px]">
        <form
          onSubmit={submit}
          className="flex max-h-[calc(100dvh-3rem)] flex-col"
        >
          <DialogHeader className="px-6 pt-6 pb-2">
            <DialogTitle className="text-base">
              {schedule === undefined ? "New schedule" : "Edit schedule"}
            </DialogTitle>
          </DialogHeader>
          <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-6 pt-3 pb-6">
            <div className="flex flex-col gap-4">
              <Field label="Name" htmlFor="schedule-title">
                <Input
                  id="schedule-title"
                  className="h-10"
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
                      onChange={(unit) =>
                        set({ unit: unit as FormState["unit"] })
                      }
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
                      onChange={(event) =>
                        set({ timezone: event.target.value })
                      }
                    />
                  </Field>
                </div>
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
                    Next run {preview.text}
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
          </div>
          <DialogFooter className="m-0 items-center rounded-b-xl px-6 py-4 sm:justify-end">
            {problem === undefined ? null : (
              <p role="alert" className="mr-auto text-sm text-destructive">
                {problem}
              </p>
            )}
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {schedule === undefined ? "Create" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
