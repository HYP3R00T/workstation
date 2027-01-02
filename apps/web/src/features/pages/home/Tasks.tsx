// The card on Home of what the person decided to do and what they parked. A task starts with its project's Lead, an idea
// is talked over with the assistant, and the words of both lead back to where they were said.
import type {
  TaskItem,
  TaskKind,
  TaskSuggestion,
  Workspace,
} from "@workstation/protocol";
import {
  Button,
  cn,
  ErrorLine,
  Hint,
  IconButton,
  Tabs,
  TabsList,
  TabsTrigger,
} from "@workstation/ui";
import {
  CheckIcon,
  ClockIcon,
  LightbulbIcon,
  PlusIcon,
  SparklesIcon,
  XIcon,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { ProjectIcon } from "@/components/ProjectIcon.tsx";
import { agoPhrase } from "@/lib/ago.ts";
import { useNow } from "@/lib/use-now.ts";
import { notify } from "@/state/news/notice.ts";
import { useAsk } from "@/state/window/ask.ts";
import { ATHENA } from "@/state/window/tab-moves.ts";
import { openConversation } from "@/state/window/tabs.ts";
import {
  addTask,
  answerSuggestion,
  changeTask,
  forgetTask,
  useBrief,
  useTasks,
} from "@/state/workspace/tasks.ts";
import { HomeCard } from "./HomeCard.tsx";

/** How many it names before the rest wait behind a button. */
const MOST = 6;

const isToday = (at: number, now: number) =>
  new Date(at).toDateString() === new Date(now).toDateString();

export function Tasks({ workspace }: { workspace: Workspace }) {
  const items = useTasks();
  const suggestions = useBrief()?.suggestions ?? [];
  const now = useNow(60_000);
  const [kind, setKind] = useState<TaskKind>("task");
  const [all, setAll] = useState(false);
  const [problem, setProblem] = useState<string>();
  if (items === undefined) return null;
  const open = (which: TaskKind) =>
    items.filter((item) => item.kind === which && item.done === undefined);
  // The newest idea first; tasks in the order they came, with what was done today where it was.
  const listed =
    kind === "idea"
      ? open("idea").sort((a, b) => b.at - a.at)
      : items.filter(
          (item) =>
            item.kind === "task" &&
            (item.done === undefined || isToday(item.done, now)),
        );
  const shown = all ? listed : listed.slice(0, MOST);
  const doing = async (work: Promise<string | undefined>) =>
    setProblem(await work);
  return (
    <HomeCard
      title={
        <Tabs
          value={kind}
          onValueChange={(next) => {
            setKind(next as TaskKind);
            setAll(false);
          }}
        >
          <TabsList variant="line" className="-ml-1.5">
            <Tab value="task" count={open("task").length}>
              Tasks
            </Tab>
            <Tab value="idea" count={open("idea").length}>
              Parked
            </Tab>
          </TabsList>
        </Tabs>
      }
    >
      <ul>
        {shown.map((item) => (
          <Row
            key={item.id}
            item={item}
            now={now}
            workspace={workspace}
            doing={doing}
          />
        ))}
        {kind === "task"
          ? suggestions.map((item) => (
              <Suggestion
                key={item.id}
                item={item}
                workspace={workspace}
                doing={doing}
              />
            ))
          : null}
      </ul>
      {shown.length === listed.length ? null : (
        <Button
          variant="ghost"
          size="sm"
          className="ml-8 text-muted-foreground"
          onClick={() => setAll(true)}
        >
          {listed.length - shown.length} more
        </Button>
      )}
      <Add key={kind} kind={kind} doing={doing} />
      <ErrorLine className="px-2.5 pb-1">{problem}</ErrorLine>
    </HomeCard>
  );
}

const Tab = ({
  value,
  count,
  children,
}: {
  value: TaskKind;
  count: number;
  children: ReactNode;
}) => (
  <TabsTrigger value={value} className="text-[15px] font-medium">
    {children}
    {count === 0 ? null : (
      <span className="text-xs font-normal text-muted-foreground tabular-nums">
        {count}
      </span>
    )}
  </TabsTrigger>
);

const QUIET =
  "opacity-0 group-hover/task:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100";

function Row({
  item,
  now,
  workspace,
  doing,
}: {
  item: TaskItem;
  now: number;
  workspace: Workspace;
  doing: (work: Promise<string | undefined>) => Promise<void>;
}) {
  const ask = useAsk(workspace);
  const project = workspace.projects.find(({ id }) => id === item.projectId);
  const from = workspace.conversations.find(
    ({ id }) => id === item.conversationId,
  );
  const done = item.done !== undefined;
  const idea = item.kind === "idea";
  const forget = async () => {
    await doing(forgetTask(item.id));
    const { kind, text, projectId, conversationId } = item;
    notify({
      text: `Forgot “${text}”`,
      action: {
        label: "Undo",
        run: () => void addTask({ kind, text, projectId, conversationId }),
      },
    });
  };
  const words = (
    <span
      className={cn(
        "block break-words",
        done && "text-muted-foreground line-through",
      )}
    >
      {item.text}
    </span>
  );
  return (
    <li className="group/task flex items-start gap-3 rounded-lg px-2.5 py-2 text-sm hover:bg-foreground/4">
      {idea ? (
        <LightbulbIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      ) : (
        <Hint
          label={done ? "Not done yet" : "Done"}
          render={
            <button
              type="button"
              aria-pressed={done}
              aria-label={`Done: ${item.text}`}
              onClick={() => void doing(changeTask(item.id, { done: !done }))}
              className={cn(
                "mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border border-muted-foreground/60 outline-none hover:border-foreground focus-visible:ring-2 focus-visible:ring-ring",
                done && "border-success bg-success text-background",
              )}
            />
          }
        >
          {done ? <CheckIcon className="size-3" /> : null}
        </Hint>
      )}
      <div className="min-w-0 flex-1">
        {from === undefined ? (
          words
        ) : (
          <Hint
            label={from.title}
            render={
              <button
                type="button"
                onClick={() => openConversation(from.id)}
                className="block w-full rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            }
          >
            {words}
          </Hint>
        )}
        {idea || project !== undefined ? (
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            {project === undefined ? null : (
              <>
                <ProjectIcon
                  icon={project.icon}
                  color={project.color}
                  project={project.id}
                  className="size-3"
                />
                <span className="truncate">{project.name}</span>
              </>
            )}
            {idea ? <span>{agoPhrase(item.at, now)}</span> : null}
          </span>
        ) : null}
      </div>
      {done ? null : (
        <div className="flex shrink-0 items-center gap-1">
          {idea ? (
            <IconButton
              label="Forget it"
              className={QUIET}
              onClick={() => void forget()}
            >
              <XIcon />
            </IconButton>
          ) : (
            <IconButton
              label="Park it for later"
              className={QUIET}
              onClick={() => void doing(changeTask(item.id, { kind: "idea" }))}
            >
              <ClockIcon />
            </IconButton>
          )}
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              void ask(
                idea
                  ? {
                      space: ATHENA,
                      text: `Let’s go back to an idea I parked: ${item.text}\nRemind me what we said and what is still open.`,
                    }
                  : {
                      space: project?.id ?? ATHENA,
                      text: `Let’s do this now: ${item.text}`,
                    },
              )
            }
          >
            {idea ? "Discuss" : "Start"}
          </Button>
        </div>
      )}
    </li>
  );
}

/** A task the daily brief thinks of, with where it is from. It is none until the person adds it. */
function Suggestion({
  item,
  workspace,
  doing,
}: {
  item: TaskSuggestion;
  workspace: Workspace;
  doing: (work: Promise<string | undefined>) => Promise<void>;
}) {
  const from = workspace.conversations.find(
    ({ id }) => id === item.conversationId,
  );
  const project = workspace.projects.find(({ id }) => id === item.projectId);
  // A Lead's conversation is called after its project.
  const source =
    from?.coordinatorOf === undefined ? from?.title : project?.name;
  return (
    <li className="group/task flex items-start gap-3 rounded-lg px-2.5 py-2 text-sm hover:bg-foreground/4">
      <Hint
        label={`${workspace.profile.name} suggests`}
        render={<span className="mt-0.5 shrink-0 text-muted-foreground" />}
      >
        <SparklesIcon className="size-4" />
      </Hint>
      <div className="min-w-0 flex-1">
        <span className="block break-words text-muted-foreground">
          {item.text}
        </span>
        {from === undefined || source === undefined ? null : (
          <button
            type="button"
            onClick={() => openConversation(from.id)}
            className="max-w-full truncate rounded-sm text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            From {source}
          </button>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <IconButton
          label="No, thanks"
          className={QUIET}
          onClick={() => void doing(answerSuggestion(item.id, false))}
        >
          <XIcon />
        </IconButton>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void doing(answerSuggestion(item.id, true))}
        >
          Add
        </Button>
      </div>
    </li>
  );
}

/** The last line, where another one is written. */
function Add({
  kind,
  doing,
}: {
  kind: TaskKind;
  doing: (work: Promise<string | undefined>) => Promise<void>;
}) {
  const [text, setText] = useState("");
  const label = kind === "task" ? "Add a task" : "Park an idea";
  return (
    <form
      className="flex items-center gap-3 rounded-lg px-2.5 text-sm focus-within:bg-foreground/4"
      onSubmit={(event) => {
        event.preventDefault();
        if (text.trim() === "") return;
        void doing(
          addTask({ kind, text: text.trim() }).then((problem) => {
            if (problem === undefined) setText("");
            return problem;
          }),
        );
      }}
    >
      <PlusIcon className="size-4 shrink-0 text-muted-foreground" />
      <input
        aria-label={label}
        placeholder={label}
        maxLength={500}
        value={text}
        onChange={(event) => setText(event.target.value)}
        className="h-9 min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
      />
    </form>
  );
}
