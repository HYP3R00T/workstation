// What an opened group shows, by what it is: a line about it, and then a project's conversations, a conversation's
// answers, a model's accounts, a schedule's runs. A conversation opens to its answers that are in the group.
import type {
  Schedule,
  WorkGrouping,
  WorkInside,
  WorkSection,
  WorkTalk,
} from "@workstation/protocol";
import { ErrorLine } from "@workstation/ui";
import { useState } from "react";
import {
  friendlyTime,
  whenText,
} from "@/features/conversation/schedules/form.ts";
import { useSchedules } from "@/features/conversation/schedules/use-schedules.ts";
import { Answers } from "./Answers.tsx";
import { contextOf } from "./context.ts";
import { choose, type Filters, within } from "./filters.ts";
import { ThingName, type ThingOf } from "./things.tsx";
import { useWork } from "./use-work.ts";
import { useShown, WorkLine } from "./WorkLine.tsx";
import { whenText as timeOf } from "./words.ts";

/** How many rows of a list show at first. */
const FEW = 5;

type Shared = {
  /** The filters, as Core reads them, with the group. */
  query: string;
  again: string;
  now: number;
  thingOf: ThingOf;
  onOpen: (id: number) => void;
};

export function Inside({
  kind,
  of,
  ...shared
}: Shared & { kind: WorkGrouping; of: string }) {
  const { query, again, now, thingOf } = shared;
  const inGroup = `${query}&key=${encodeURIComponent(of)}`;
  const { value, failed } = useWork<WorkInside>(
    `/api/work/inside?${inGroup}`,
    again,
  );
  if (value === undefined)
    return failed ? (
      <ErrorLine className="ml-10 text-sm">
        Core did not answer with this work.
      </ErrorLine>
    ) : null;
  const narrow = within(query, kind, of);
  return (
    <div className="mb-4 @min-[38rem]:ml-10">
      <p className="px-3 pt-0.5 pb-1.5 text-[13.5px] text-muted-foreground tabular-nums">
        {contextOf(kind, of, value, now, (key) => {
          const { name, beside } = thingOf("model", { key });
          return beside === undefined ? name : `${name} on ${beside}`;
        })}
      </p>
      {kind === "conversation" ? <Answers {...shared} query={inGroup} /> : null}
      {value.sections.map((section, index) => (
        <Section
          // biome-ignore lint/suspicious/noArrayIndexKey: a project may have no id
          key={index}
          section={section}
          kind={kind}
          narrow={narrow}
          {...shared}
        />
      ))}
    </div>
  );
}

const TITLES = {
  model: "Models",
  account: "Accounts it ran on",
  project: "Projects",
} as const;

function Section({
  section,
  kind,
  narrow,
  ...shared
}: Shared & {
  section: WorkSection;
  kind: WorkGrouping;
  /** The filters with the group among them. */
  narrow: string;
}) {
  const { count, rest } = useShown(FEW);
  const { thingOf } = shared;
  const all = section.rows.length;
  const title =
    section.kind === "talks"
      ? section.project === undefined
        ? undefined
        : thingOf("project", section.project).name
      : section.kind === "schedules"
        ? undefined
        : section.kind === "project" && kind === "model"
          ? "Projects that used it"
          : TITLES[section.kind];
  return (
    <section aria-label={title}>
      {title === undefined ? null : (
        <h3 className="px-3 pt-2.5 pb-1 text-[13px] text-muted-foreground">
          {title}
        </h3>
      )}
      {section.kind === "talks" ? (
        section.rows
          .slice(0, count)
          .map((talk) => (
            <Talk
              key={talk.conversationId}
              talk={talk}
              narrow={narrow}
              {...shared}
            />
          ))
      ) : section.kind === "schedules" ? (
        <Scheduled
          rows={section.rows.slice(0, count)}
          narrow={narrow}
          {...shared}
        />
      ) : (
        section.rows.slice(0, count).map((choice) => {
          const thing = thingOf(section.kind, choice);
          return (
            <WorkLine
              key={choice.key}
              icon={thing.icon("size-4.5")}
              title={<ThingName thing={thing} />}
              tokens={choice.tokens}
              onClick={
                choice.key === "" || choice.key === "earlier"
                  ? undefined
                  : () =>
                      choose({ [section.kind]: choice.key } as Partial<Filters>)
              }
            />
          );
        })
      )}
      {rest(all)}
      {section.left > 0 && count >= all ? (
        <p className="px-3 py-1 text-[13px] text-muted-foreground">
          {section.left.toLocaleString()} more are not shown. A filter or a
          search finds them.
        </p>
      ) : null}
    </section>
  );
}

const answersText = (count: number) =>
  `${count.toLocaleString()} answer${count === 1 ? "" : "s"}`;

function Talk({
  talk,
  narrow,
  schedule,
  ...shared
}: Shared & {
  talk: WorkTalk;
  narrow: string;
  /** The one that started it, for a row that stands for a schedule. */
  schedule?: Schedule | undefined;
}) {
  const [open, setOpen] = useState(false);
  const { now, thingOf } = shared;
  const key = String(talk.conversationId);
  const thing = thingOf("conversation", {
    ...{ key, name: talk.title },
    projects:
      talk.project === undefined
        ? []
        : [
            talk.projectName === undefined
              ? { key: talk.project }
              : { key: talk.project, name: talk.projectName },
          ],
  });
  const facts =
    schedule === undefined
      ? [answersText(talk.answers), timeOf(talk.at, now)]
      : [
          whenText(schedule.when),
          schedule.nextAt === undefined
            ? schedule.enabled
              ? undefined
              : "switched off"
            : `next ${friendlyTime(schedule.nextAt, now)}`,
        ];
  const last = [
    schedule === undefined ? undefined : `${timeOf(talk.at, now)}:`,
    talk.text ??
      (schedule === undefined
        ? undefined
        : talk.outcome === "failed"
          ? "failed"
          : "done"),
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <>
      <WorkLine
        icon={thing.icon("size-4.5")}
        title={schedule?.title ?? schedule?.prompt ?? thing.name}
        facts={facts.filter(Boolean).join(" · ")}
        tokens={talk.tokens}
        text={last === "" ? undefined : last}
        bad={talk.outcome === "failed"}
        open={open}
        onClick={() => setOpen(!open)}
      />
      {open ? (
        <div className="mb-2 ml-5 border-l border-foreground/10 pl-1">
          <Answers
            {...shared}
            query={
              talk.schedule === undefined
                ? `${narrow}&group=conversation&key=${key}`
                : `${narrow}&group=by&key=schedule&schedule=${encodeURIComponent(talk.schedule)}`
            }
          />
        </div>
      ) : null}
    </>
  );
}

/** Each schedule with when it runs; one that is gone, or that nobody wrote down, by its conversation. */
function Scheduled({
  rows,
  ...shared
}: Shared & { rows: readonly WorkTalk[]; narrow: string }) {
  const { schedules = [] } = useSchedules();
  return rows.map((talk) => (
    <Talk
      key={talk.schedule ?? talk.conversationId}
      talk={talk}
      schedule={schedules.find(({ id, where, runs = [] }) =>
        talk.schedule === undefined
          ? ("conversationId" in where &&
              where.conversationId === talk.conversationId) ||
            runs.some((run) => run.conversationId === talk.conversationId)
          : id === talk.schedule,
      )}
      {...shared}
    />
  ));
}
