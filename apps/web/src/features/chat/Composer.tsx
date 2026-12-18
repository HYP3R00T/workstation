// The message box: grows with the text, sends with Enter (or Ctrl+Enter, by preference), and turns a leading "/"
// into a list of commands, a leading "#" into a list of agents, "$" into a list of skills and "@" into a list of the
// project's files and folders, to pick with the arrow keys (the list has a fixed height and scrolls). `#agent`, `$skill`
// and `@path` are drawn as marked words under the text; a path is always relative to the project's folder. A message
// that is only `#name` (or `#`) switches the agent without sending anything. Under it, "+" adds files, folders and commands on the left; the
// model on the right, beside the main button. The box stays typeable while the agent works. The main button follows
// `composerAction`: Send; Stop while the agent works and the box is empty; Steer (the default) or Queue once something
// is typed, with Stop kept beside it and Alt+Enter doing the other; Continue after a stopped or failed answer. Images
// come in from "+", a paste or a drop, and show above the text until sent.
import type { ImageAttachment, ProjectPaths } from "@workstation/protocol";
import { SKILL_GROUPS } from "@workstation/protocol";
import {
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  Kbd,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workstation/ui";
import {
  ArrowUpIcon,
  CheckIcon,
  CornerDownRightIcon,
  FileIcon,
  ImageIcon,
  ListPlusIcon,
  PaperclipIcon,
  PlayIcon,
  PlusIcon,
  SlashIcon,
  SquareIcon,
  XIcon,
} from "lucide-react";
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { useCommands } from "@/commands/CommandProvider.tsx";
import { FolderChooser } from "@/components/FolderChooser.tsx";
import { AgentFace } from "@/features/agents/AgentFace.tsx";
import type { AgentRef } from "@/features/agents/use-agents.ts";
import { usePreferences } from "@/features/preferences/use-preferences.tsx";
import { groupTitle } from "@/features/skills/groups.ts";
import { mayFocusComposer, pageSurroundings } from "./composer-focus.ts";
import { composerAction, type WhenBusy } from "./composer-state.ts";
import { CYCLE_MODE } from "./ModeControl.tsx";
import type { SkillRef } from "./mentions.tsx";
import { onPrefill, takePrefill } from "./prefill.ts";
import { TokenInput, type TokenInputHandle } from "./TokenInput.tsx";
import { TOKEN_ICONS } from "./token-icons.tsx";

/** The slash command a draft names, such as "/model", when the draft is only that. */
function slashName(draft: string): string | undefined {
  const text = draft.trim();
  return /^\/[\w:.-]*$/.test(text) ? text : undefined;
}

/** What the caret is in the middle of typing, when it is a leading `#agent`, a `$skill` or an `@path`. */
type Trigger = {
  kind: "agent" | "skill" | "path";
  start: number;
  query: string;
};

/** A draft that is only `#name` or `#`: it switches the agent and sends nothing. */
function lonelyAgent(draft: string): string | undefined {
  return /^#([A-Za-z0-9._-]*)$/.exec(draft.trim())?.[1];
}

function triggerAt(draft: string, caret: number): Trigger | undefined {
  const before = draft.slice(0, caret);
  const agent = /^(\s*)#([\w.-]*)$/.exec(before);
  if (agent !== null)
    return {
      kind: "agent",
      start: (agent[1] ?? "").length,
      query: agent[2] ?? "",
    };
  const skill = /(?<![\w$])\$([\w.-]*)$/.exec(before);
  if (skill !== null)
    return { kind: "skill", start: skill.index, query: skill[1] ?? "" };
  const quoted = /(?<![\w@])@"([^"\n]*)$/.exec(before);
  if (quoted !== null)
    return { kind: "path", start: quoted.index, query: quoted[1] ?? "" };
  const path = /(?<![\w@])@([^\s"@]*)$/.exec(before);
  if (path !== null)
    return { kind: "path", start: path.index, query: path[1] ?? "" };
  return undefined;
}

/** A path as it is written in a message: quoted when it has spaces. */
function writePath(path: string): string {
  return /\s/.test(path) ? `@"${path}"` : `@${path}`;
}

/** One row of the list above the box. */
type Option = {
  key: string;
  label: string;
  hint: string;
  /** Where it comes from, kept at the end of its row. */
  tag?: string;
  icon: "command" | "skill" | "file" | "folder" | "agent";
  /** The agent's own face, drawn instead of the icon. */
  face?: AgentRef;
  /** The current value in a command's list: ticked at the right. */
  checked?: boolean;
  choose: () => void;
};

const MENU_ICONS = {
  command: SlashIcon,
  skill: TOKEN_ICONS.skill,
  file: TOKEN_ICONS.file,
  folder: TOKEN_ICONS.folder,
  agent: TOKEN_ICONS.agent,
} as const;

const IMAGE_TYPES = new Set<string>([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/bmp",
]);
const MAX_IMAGES = 8;
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

export type Attached = ImageAttachment & { url: string };

export function readImage(file: File): Promise<Attached> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result);
      resolve({
        mimeType: file.type as ImageAttachment["mimeType"],
        data: url.slice(url.indexOf(",") + 1),
        url,
      });
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export function Composer({
  busy,
  onSend,
  onStop,
  onContinue,
  controls,
  placeholder = "Message the agent",
  images: allowImages = false,
  skills = [],
  agents = [],
  activeAgent,
  onAgent,
  pathScope,
  focusKey,
}: {
  /** Changes when another conversation is shown: the box takes focus then, unless the user is busy elsewhere. */
  focusKey?: unknown;
  /** Skills `$` offers, and `$name` marks. */
  skills?: readonly SkillRef[];
  /** Agents `#` offers at the start of a message, and `#name` marks. */
  agents?: readonly AgentRef[];
  /** The agent the conversation is now, so `#` alone can drop it. */
  activeAgent?: string | undefined;
  /** Switches the conversation to an agent, or with `null` back to itself; says why when it cannot. */
  onAgent?: (name: string | null) => Promise<string | undefined>;
  /** Where `@` looks for files: `conversation=<id>` or `project=<id>`; none, no paths. */
  pathScope?: string | undefined;
  busy: boolean;
  /** Images can be attached: from "+", a paste or a drop. */
  images?: boolean;
  /** Choices for the next message, at the right under the box: the model and its thinking level. */
  controls?: ReactNode;
  placeholder?: string;
  /** `steer` joins the work under way; without a mode, a message sent while busy waits for the answer. */
  onSend: (
    text: string,
    mode?: "steer",
    images?: readonly ImageAttachment[],
  ) => void;
  onStop: () => Promise<string | undefined>;
  /** Given when the last answer stopped or failed and can go on: the empty box's main button continues it. */
  onContinue?: () => void;
}) {
  const [whenBusy, setWhenBusy] = useState<WhenBusy>("steer");
  const [draft, setDraft] = useState("");
  const [highlight, setHighlight] = useState(0);
  const [problem, setProblem] = useState<string>();
  const [picking, setPicking] = useState(false);
  const [attached, setAttached] = useState<Attached[]>([]);
  const [caret, setCaret] = useState(0);
  const [dismissed, setDismissed] = useState<number>();
  const [paths, setPaths] = useState<ProjectPaths>();
  const [focused, setFocused] = useState(false);
  const preferences = usePreferences();
  const showHint = preferences.value("appearance.composerHint") !== false;
  // Appearance › Send with: Enter, or Ctrl+Enter (Cmd on a Mac) with Enter adding a line.
  const sendWithModifier =
    preferences.value("appearance.sendWith") === "mod-enter";
  const sendKey = sendWithModifier ? "Ctrl+Enter" : "Enter";
  const spellCheck = preferences.value("appearance.spellCheck") === true;
  const imageInput = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  /** Adds the image files among `files`; says why when one cannot be added. */
  const attach = async (files: Iterable<File>) => {
    const chosen = [...files].filter((file) => IMAGE_TYPES.has(file.type));
    if (chosen.length === 0) return false;
    if (chosen.some((file) => file.size > MAX_IMAGE_BYTES)) {
      setProblem("Images must be under 15 MB.");
      return true;
    }
    const read = await Promise.all(chosen.map(readImage)).catch(() => []);
    setAttached((current) => [...current, ...read].slice(0, MAX_IMAGES));
    if (attached.length + read.length > MAX_IMAGES)
      setProblem(`At most ${MAX_IMAGES} images.`);
    setTimeout(() => box.current?.focus(), 0);
    return true;
  };
  /** Adds text at the end of the draft, on its own, and puts the cursor after it. */
  const insert = (text: string) => {
    setDraft((current) =>
      current === "" || /\s$/.test(current)
        ? `${current}${text} `
        : `${current} ${text} `,
    );
    setTimeout(() => box.current?.focus(), 0);
  };
  const box = useRef<TokenInputHandle>(null);
  // Text another page left for the next message box, such as Ask agent on a project's GitHub list.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `focusKey` is the trigger.
  useEffect(() => {
    const take = () => {
      const text = takePrefill();
      if (text === undefined) return;
      setDraft(text);
      setTimeout(() => box.current?.focus(), 0);
    };
    take();
    return onPrefill(take);
  }, [focusKey]);
  // Showing a conversation (or the composer mounting) puts the cursor in the box.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `focusKey` is the trigger.
  useEffect(() => {
    const frame = setTimeout(() => {
      const target = box.current;
      if (target && mayFocusComposer(pageSurroundings(target.element)))
        target.focus({ preventScroll: true });
    }, 0);
    return () => clearTimeout(frame);
  }, [focusKey]);
  const { registry, run, applies } = useCommands();

  // `/thinking ` (a command with values, its name and a space) lists those values in place of the command list.
  const valuesOf = /^\s*(\/[\w:.-]+)\s+([^\n]*)$/.exec(draft);
  const valued =
    valuesOf === null
      ? undefined
      : (() => {
          const command = registry.bySlash(valuesOf[1] ?? "");
          return command?.choices !== undefined && applies(command)
            ? { command, query: (valuesOf[2] ?? "").trim().toLowerCase() }
            : undefined;
        })();
  const typed = valued === undefined ? slashName(draft) : undefined;
  const suggestions =
    typed === undefined
      ? []
      : registry
          .all()
          .flatMap((command) =>
            (command.slash ?? [])
              .filter((name) => name.startsWith(typed.toLowerCase()))
              .map((name) => ({ name, command })),
          )
          .filter(({ command }) => applies(command))
          .sort((a, b) => a.name.localeCompare(b.name));
  const chosen = suggestions[Math.min(highlight, suggestions.length - 1)];

  const skillNames = new Set(skills.map((skill) => skill.name));
  const agentNames = new Set(agents.map((agent) => agent.name));
  const trigger =
    typed !== undefined || valued !== undefined || dismissed !== undefined
      ? undefined
      : triggerAt(draft, caret);
  const pathQuery = trigger?.kind === "path" ? trigger.query : undefined;
  // Read the project's paths as the query changes, a moment after the last key.
  useEffect(() => {
    if (pathQuery === undefined || pathScope === undefined) return;
    let current = true;
    const timer = setTimeout(
      () => {
        void fetch(
          `/api/paths?${pathScope}&query=${encodeURIComponent(pathQuery)}`,
        )
          .then((response) => (response.ok ? response.json() : undefined))
          .then((body: ProjectPaths | undefined) => {
            if (current && body !== undefined) setPaths(body);
          })
          .catch(() => undefined);
      },
      pathQuery === "" ? 0 : 90,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [pathQuery, pathScope]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new scope is a new folder
  useEffect(() => setPaths(undefined), [pathScope]);

  /** Puts `text` where the `$` or `@` being typed began, with the caret after it. */
  const replaceToken = (start: number, text: string) => {
    const end = box.current?.selectionStart ?? caret;
    setDraft(`${draft.slice(0, start)}${text}${draft.slice(end)}`);
    const at = start + text.length;
    setCaret(at);
    setHighlight(0);
    setTimeout(() => {
      box.current?.focus();
      box.current?.setSelectionRange(at, at);
    }, 0);
  };
  /** Makes the conversation an agent (or itself again) without sending a message. */
  const switchAgent = async (name: string | null) => {
    setDraft("");
    setCaret(0);
    setHighlight(0);
    setProblem(onAgent === undefined ? undefined : await onAgent(name));
    setTimeout(() => box.current?.focus(), 0);
  };
  const options: Option[] =
    valued !== undefined
      ? (valued.command.choices?.() ?? [])
          .filter((item) => item.label.toLowerCase().includes(valued.query))
          .map((item) => ({
            key: item.id,
            label: item.label,
            hint: "",
            icon: "command" as const,
            checked: item.current,
            choose: () => {
              setDraft("");
              item.pick();
            },
          }))
      : typed !== undefined
        ? suggestions.map(({ name, command }) => ({
            key: name,
            label: name,
            hint: command.title,
            icon: "command" as const,
            // A command with values opens them here; one without runs.
            choose: () =>
              command.choices === undefined
                ? runSlash(name)
                : setDraft(`${name} `),
          }))
        : trigger?.kind === "agent"
          ? [
              ...(activeAgent !== undefined && trigger.query === ""
                ? [
                    {
                      key: "#",
                      label: "#",
                      hint: `Be yourself again, without ${activeAgent}`,
                      tag: "",
                      icon: "agent" as const,
                      choose: () => void switchAgent(null),
                    },
                  ]
                : []),
              ...agents
                .filter((agent) =>
                  agent.name
                    .toLowerCase()
                    .includes(trigger.query.toLowerCase()),
                )
                .sort(
                  (a, b) =>
                    Number(
                      b.name
                        .toLowerCase()
                        .startsWith(trigger.query.toLowerCase()),
                    ) -
                      Number(
                        a.name
                          .toLowerCase()
                          .startsWith(trigger.query.toLowerCase()),
                      ) || a.name.localeCompare(b.name),
                )
                .map((agent) => ({
                  key: agent.name,
                  label: agent.name,
                  hint: agent.description,
                  tag: agent.mode === "ask" ? "Subagent" : "",
                  icon: "agent" as const,
                  face: agent,
                  choose: () => replaceToken(trigger.start, `#${agent.name} `),
                })),
            ]
          : trigger?.kind === "skill"
            ? skills
                .filter((skill) =>
                  skill.name
                    .toLowerCase()
                    .includes(trigger.query.toLowerCase()),
                )
                .sort(
                  (a, b) =>
                    Number(
                      b.name
                        .toLowerCase()
                        .startsWith(trigger.query.toLowerCase()),
                    ) -
                      Number(
                        a.name
                          .toLowerCase()
                          .startsWith(trigger.query.toLowerCase()),
                      ) ||
                    SKILL_GROUPS.findIndex((group) => group.id === a.group) -
                      SKILL_GROUPS.findIndex((group) => group.id === b.group) ||
                    a.name.localeCompare(b.name),
                )
                .map((skill) => ({
                  key: skill.name,
                  label: skill.name,
                  hint: skill.description,
                  tag: skill.group === undefined ? "" : groupTitle(skill.group),
                  icon: "skill" as const,
                  choose: () => replaceToken(trigger.start, `$${skill.name} `),
                }))
            : trigger?.kind === "path" && paths !== undefined
              ? paths.entries.map((entry) => ({
                  key: entry.path,
                  label: entry.path,
                  hint: "",
                  icon: entry.dir ? ("folder" as const) : ("file" as const),
                  // A folder keeps the list open to go further in; a file ends the mention.
                  choose: () =>
                    replaceToken(
                      trigger.start,
                      entry.dir
                        ? `${writePath(entry.path).replace(/"$/, "")}`
                        : `${writePath(entry.path)} `,
                    ),
                }))
              : [];
  const noFolder =
    trigger?.kind === "path" &&
    (pathScope === undefined || paths?.root === undefined) &&
    (pathScope === undefined || paths !== undefined);
  const menuOpen = options.length > 0 || noFolder;
  const selected = Math.min(highlight, Math.max(options.length - 1, 0));
  // Keep the highlighted row in view while the arrow keys walk a long list.
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll when the row or the list changes
  useEffect(() => {
    list.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [selected, options.length]);
  /** Types a `$` or `@` at the end of the draft, which opens its list. */
  const startToken = (mark: "$" | "@") => {
    const next = /(^|\s)$/.test(draft) ? `${draft}${mark}` : `${draft} ${mark}`;
    setDraft(next);
    setCaret(next.length);
    setDismissed(undefined);
    setHighlight(0);
    setTimeout(() => box.current?.focus(), 0);
  };
  const runSlash = (name: string) => {
    const command = registry.bySlash(name);
    if (command === undefined) return false;
    setDraft("");
    return run(command.id);
  };
  const action = composerAction({
    busy,
    hasDraft: draft.trim() !== "" || attached.length > 0,
    canContinue: onContinue !== undefined,
    whenBusy,
  });
  const submit = (how: "send" | "steer" | "queue" = "send") => {
    const text = draft.trim();
    if (text === "" && attached.length === 0) return;
    // A slash name runs its command; anything else is a message.
    if (typed !== undefined && chosen !== undefined) {
      const command = registry.bySlash(chosen.name);
      if (command?.choices !== undefined) {
        setDraft(`${chosen.name} `);
        return;
      }
      runSlash(typed === chosen.name ? typed : chosen.name);
      return;
    }
    // `#name` or `#` alone switches the agent; a name no agent has is sent, so Core says so.
    const lonely = lonelyAgent(text);
    if (
      lonely !== undefined &&
      attached.length === 0 &&
      onAgent !== undefined &&
      (lonely === "" ||
        agents.some((agent) => agent.name === lonely && agent.mode === "be"))
    ) {
      void switchAgent(lonely === "" ? null : lonely);
      return;
    }
    const images = attached.map(({ mimeType, data }) => ({ mimeType, data }));
    const withImages = images.length === 0 ? undefined : images;
    if (how === "steer" && busy) onSend(text, "steer", withImages);
    else onSend(text, undefined, withImages);
    setDraft("");
    setAttached([]);
    setProblem(undefined);
  };
  const lastEscape = useRef(0);
  const stop = async () => {
    setProblem(await onStop());
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    // Shift+Tab moves the conversation to its next mode (the mode control in this form listens).
    if (event.key === "Tab" && event.shiftKey && options.length === 0) {
      event.preventDefault();
      event.currentTarget
        .closest("form")
        ?.dispatchEvent(new CustomEvent(CYCLE_MODE));
      return;
    }
    if (options.length > 0) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : -1;
        setHighlight(
          (current) => (current + step + options.length) % options.length,
        );
        return;
      }
      if (typed === undefined) {
        // A skill or a path: Enter and Tab both take the highlighted row.
        const row = options[selected];
        if (
          row !== undefined &&
          (event.key === "Tab" || (event.key === "Enter" && !event.shiftKey)) &&
          !event.nativeEvent.isComposing
        ) {
          event.preventDefault();
          row.choose();
          return;
        }
      } else if (event.key === "Tab" && chosen !== undefined) {
        event.preventDefault();
        setDraft(
          registry.bySlash(chosen.name)?.choices === undefined
            ? chosen.name
            : `${chosen.name} `,
        );
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        if (typed !== undefined) setDraft("");
        else setDismissed(trigger?.start ?? 0);
        return;
      }
    } else if (noFolder && event.key === "Escape") {
      event.preventDefault();
      setDismissed(trigger?.start ?? 0);
      return;
    }
    // Escape twice in quick succession stops the agent while it works.
    if (event.key === "Escape" && busy) {
      const now = Date.now();
      if (now - lastEscape.current < 600) {
        event.preventDefault();
        lastEscape.current = 0;
        void stop();
      } else lastEscape.current = now;
      return;
    }
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    if (event.altKey && action.alternate !== "none") {
      event.preventDefault();
      submit(action.alternate);
      return;
    }
    const modifier = event.metaKey || event.ctrlKey;
    if (!event.shiftKey && modifier === sendWithModifier) {
      event.preventDefault();
      if (action.enter !== "none") submit(action.enter);
    }
  };

  const hint =
    showHint && focused && draft === "" && attached.length === 0 && !menuOpen;
  /** A symbol in the hint: puts it in the box and opens its picker. */
  const hintMark = (mark: "/" | "#" | "$" | "@") => {
    if (mark === "$" || mark === "@") {
      startToken(mark);
      return;
    }
    setDraft(mark);
    setCaret(1);
    setDismissed(undefined);
    setHighlight(0);
    setTimeout(() => box.current?.focus(), 0);
  };
  const marks: { mark: "/" | "#" | "$" | "@"; label: string }[] = [
    ...(pathScope === undefined
      ? []
      : [{ mark: "@" as const, label: "files" }]),
    { mark: "/", label: "commands" },
    ...(agents.length === 0 ? [] : [{ mark: "#" as const, label: "agents" }]),
    { mark: "$", label: "skills" },
  ];
  return (
    <div className={cn("shrink-0 px-4", showHint ? "pb-2" : "pb-4")}>
      <form
        className="relative mx-auto max-w-3xl"
        onFocus={() => setFocused(true)}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null))
            setFocused(false);
        }}
        onSubmit={(event) => {
          event.preventDefault();
          if (action.enter !== "none") submit(action.enter);
        }}
        onDragOver={(event) => {
          if (allowImages && event.dataTransfer.types.includes("Files"))
            event.preventDefault();
        }}
        onDrop={(event) => {
          if (!allowImages || event.dataTransfer.files.length === 0) return;
          event.preventDefault();
          void attach(event.dataTransfer.files);
        }}
      >
        {menuOpen ? (
          <div
            role="listbox"
            aria-label={
              valued !== undefined
                ? valued.command.title
                : typed !== undefined
                  ? "Slash commands"
                  : trigger?.kind === "agent"
                    ? "Agents"
                    : trigger?.kind === "skill"
                      ? "Skills"
                      : "Files and folders"
            }
            className="absolute inset-x-0 bottom-full mb-2 flex max-h-72 flex-col overflow-hidden rounded-xl border bg-popover text-sm text-popover-foreground shadow-lg"
          >
            {trigger?.kind === "path" && paths?.root !== undefined ? (
              <p className="shrink-0 truncate px-3.5 pt-2 pb-1 text-xs text-muted-foreground">
                In {paths.root}, paths relative to it
              </p>
            ) : null}
            {noFolder ? (
              <p className="px-3.5 py-2.5 text-muted-foreground">
                This conversation has no project folder, so there are no paths
                to mention.
              </p>
            ) : (
              <div
                ref={list}
                className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1"
              >
                {options.map((option, index) => {
                  const Icon = MENU_ICONS[option.icon];
                  return (
                    <button
                      key={option.key}
                      type="button"
                      role="option"
                      aria-selected={selected === index}
                      onMouseEnter={() => setHighlight(index)}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => option.choose()}
                      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left aria-selected:bg-accent aria-selected:text-accent-foreground"
                    >
                      {option.face !== undefined ? (
                        <AgentFace agent={option.face} className="size-4" />
                      ) : option.icon === "command" ? null : (
                        <Icon className="size-4 shrink-0 text-muted-foreground" />
                      )}
                      <span
                        className={cn(
                          "font-mono text-[13px]",
                          option.icon === "file" || option.icon === "folder"
                            ? "min-w-0 truncate"
                            : "shrink-0",
                        )}
                      >
                        {option.label}
                      </span>
                      {option.hint === "" ? null : (
                        <span className="min-w-0 truncate text-muted-foreground">
                          {option.hint}
                        </span>
                      )}
                      {option.checked === true ? (
                        <CheckIcon className="ml-auto size-4 shrink-0" />
                      ) : null}
                      {option.tag === undefined || option.tag === "" ? null : (
                        <span className="ml-auto shrink-0 pl-3 text-xs text-muted-foreground">
                          {option.tag}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ) : null}
        <InputGroup
          // The send button is disabled while the box is empty; that must not dim the whole box.
          // A soft card, not a form field: focus brightens its edge instead of drawing a ring.
          className="rounded-2xl border-border/70 bg-card shadow-[0_6px_24px_rgb(0_0_0/0.18)] has-[[data-slot=input-group-control]:focus-visible]:border-foreground/25! has-[[data-slot=input-group-control]:focus-visible]:ring-0! has-disabled:[&:not(:has([popover]_:disabled))]:bg-card! has-disabled:[&:not(:has([popover]_:disabled))]:opacity-100! dark:bg-card dark:has-disabled:[&:not(:has([popover]_:disabled))]:bg-card!"
        >
          {attached.length > 0 ? (
            <InputGroupAddon
              align="block-start"
              className="flex-wrap gap-2 px-3 pt-3"
            >
              {attached.map((image, index) => (
                <span key={image.url} className="group relative">
                  <img
                    src={image.url}
                    alt={`Attachment ${index + 1}`}
                    className="size-14 rounded-lg object-cover"
                  />
                  <button
                    type="button"
                    aria-label={`Remove image ${index + 1}`}
                    onClick={() =>
                      setAttached((current) =>
                        current.filter((_, at) => at !== index),
                      )
                    }
                    className="absolute -top-1.5 -right-1.5 grid size-5 place-items-center rounded-full bg-foreground text-background opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                  >
                    <XIcon className="size-3" />
                  </button>
                </span>
              ))}
            </InputGroupAddon>
          ) : null}
          <div className="relative w-full">
            <TokenInput
              ref={box}
              data-slot="input-group-control"
              data-focus="chatInput"
              aria-label="Message"
              aria-autocomplete="list"
              placeholder={placeholder}
              value={draft}
              skills={skillNames}
              agents={agentNames}
              onValueChange={(next) => {
                setDraft(next);
                setHighlight(0);
                setDismissed(undefined);
              }}
              onCaretChange={setCaret}
              spellCheck={spellCheck}
              onKeyDown={onKeyDown}
              onPaste={(event) => {
                if (!allowImages || event.clipboardData.files.length === 0)
                  return;
                const files = [...event.clipboardData.files];
                if (files.some((file) => IMAGE_TYPES.has(file.type))) {
                  event.preventDefault();
                  void attach(files);
                }
              }}
              className="max-h-60 min-h-[2.75rem] w-full overflow-y-auto px-4 pt-3 pb-1 text-(length:--chat-text) leading-relaxed break-words whitespace-pre-wrap outline-none data-[empty=true]:before:pointer-events-none data-[empty=true]:before:text-muted-foreground data-[empty=true]:before:content-[attr(data-placeholder)]"
            />
          </div>
          <InputGroupAddon
            align="block-end"
            className="cursor-default gap-1 px-2.5 pb-2.5 font-normal"
          >
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <InputGroupButton
                    variant="ghost"
                    size="icon-xs"
                    aria-label="Add"
                    className="size-7 rounded-full"
                  />
                }
              >
                <PlusIcon />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                side="top"
                align="start"
                sideOffset={12}
                className="min-w-52"
              >
                <DropdownMenuGroup>
                  <DropdownMenuLabel>Add</DropdownMenuLabel>
                  <DropdownMenuItem onClick={() => setPicking(true)}>
                    <PaperclipIcon />
                    Files and folders
                  </DropdownMenuItem>
                  {allowImages ? (
                    <DropdownMenuItem
                      onClick={() => imageInput.current?.click()}
                    >
                      <ImageIcon />
                      Images
                    </DropdownMenuItem>
                  ) : null}
                  <DropdownMenuItem
                    onClick={() => {
                      setDraft("/");
                      setHighlight(0);
                      setTimeout(() => box.current?.focus(), 0);
                    }}
                  >
                    <SlashIcon />
                    Commands
                  </DropdownMenuItem>
                  {agents.length === 0 ? null : (
                    <DropdownMenuItem
                      onClick={() => {
                        setDraft("#");
                        setCaret(1);
                        setDismissed(undefined);
                        setHighlight(0);
                        setTimeout(() => box.current?.focus(), 0);
                      }}
                    >
                      <TOKEN_ICONS.agent />
                      Agents
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem onClick={() => startToken("$")}>
                    <TOKEN_ICONS.skill />
                    Skills
                  </DropdownMenuItem>
                  {pathScope === undefined ? null : (
                    <DropdownMenuItem onClick={() => startToken("@")}>
                      <FileIcon />
                      Mention a path
                    </DropdownMenuItem>
                  )}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
            <div className="flex-1" />
            {problem !== undefined ? (
              <span role="alert" className="text-xs text-destructive">
                {problem}
              </span>
            ) : null}
            {controls}
            {busy ? (
              <fieldset
                aria-label="A message sent while the agent works"
                className="m-0 flex rounded-full border-0 bg-muted p-0.5"
              >
                <BoxButton
                  label="Steer: join the work now"
                  shortcut={whenBusy === "steer" ? sendKey : "Alt+Enter"}
                  pressed={whenBusy === "steer"}
                  inset
                  onClick={() => setWhenBusy("steer")}
                >
                  <CornerDownRightIcon />
                </BoxButton>
                <BoxButton
                  label="Queue: send after the answer"
                  shortcut={whenBusy === "queue" ? sendKey : "Alt+Enter"}
                  pressed={whenBusy === "queue"}
                  inset
                  onClick={() => setWhenBusy("queue")}
                >
                  <ListPlusIcon />
                </BoxButton>
              </fieldset>
            ) : null}
            {action.stopBeside || action.primary === "stop" ? (
              <BoxButton
                label="Stop"
                shortcut="Esc Esc"
                primary={action.primary === "stop"}
                onClick={() => void stop()}
              >
                <SquareIcon className="size-3 fill-current" />
              </BoxButton>
            ) : null}
            {action.primary === "continue" ? (
              <BoxButton
                label="Continue the stopped answer"
                shortcut="/continue"
                primary
                {...(onContinue === undefined ? {} : { onClick: onContinue })}
              >
                <PlayIcon className="size-3.5 fill-current" />
              </BoxButton>
            ) : null}
            {action.primary === "steer" || action.primary === "queue" ? (
              <BoxButton
                label={action.primary === "steer" ? "Steer" : "Queue"}
                shortcut={sendKey}
                primary
                submit
              >
                {action.primary === "steer" ? (
                  <CornerDownRightIcon />
                ) : (
                  <ListPlusIcon />
                )}
              </BoxButton>
            ) : null}
            {action.primary === "send" ? (
              <BoxButton
                label="Send"
                shortcut={sendKey}
                primary
                submit
                disabled={action.disabled}
              >
                <ArrowUpIcon />
              </BoxButton>
            ) : null}
          </InputGroupAddon>
        </InputGroup>
        {/* A line of its own under the box, lined up with the text in it. Its room stays while it is hidden, so showing
            it moves nothing; its buttons keep the box focused. */}
        {showHint ? (
          <p
            className={cn(
              "mt-2 flex h-4 items-center gap-3 overflow-hidden px-2 text-[11px] whitespace-nowrap text-muted-foreground/80 transition-opacity duration-(--motion-duration)",
              hint ? "opacity-100" : "opacity-70",
            )}
          >
            <span
              className="flex items-center gap-1"
              title="Shift+Tab changes the mode"
            >
              <HintKey>⇧</HintKey>
              <HintKey>Tab</HintKey> mode
            </span>
            {marks.map(({ mark, label }) => (
              <button
                key={mark}
                type="button"
                tabIndex={-1}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => hintMark(mark)}
                className="flex items-center gap-1 rounded hover:text-foreground"
              >
                <HintKey>{mark}</HintKey> {label}
              </button>
            ))}
          </p>
        ) : null}
      </form>
      <input
        ref={imageInput}
        type="file"
        accept={[...IMAGE_TYPES].join(",")}
        multiple
        hidden
        onChange={(event) => {
          if (event.target.files !== null) void attach(event.target.files);
          event.target.value = "";
        }}
      />
      <FolderChooser
        open={picking}
        files
        onClose={() => setPicking(false)}
        onChoose={(paths) => {
          setPicking(false);
          insert(
            paths
              .map((path) => (/\s/.test(path) ? `"${path}"` : path))
              .join(" "),
          );
        }}
      />
    </div>
  );
}

/** A round icon button in the message box, named by its tooltip (with its key) and its aria-label. */
function BoxButton({
  label,
  shortcut,
  primary = false,
  pressed,
  inset = false,
  submit = false,
  disabled = false,
  onClick,
  children,
}: {
  label: string;
  shortcut?: string;
  primary?: boolean;
  /** A toggle's state. */
  pressed?: boolean;
  /** Sits inside a padded track (the steer/queue toggle): 24px, so the track matches the 28px of every other control. */
  inset?: boolean;
  submit?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <InputGroupButton
            type={submit ? "submit" : "button"}
            variant={primary ? "default" : "ghost"}
            size="icon-xs"
            aria-label={label}
            {...(pressed === undefined ? {} : { "aria-pressed": pressed })}
            disabled={disabled}
            {...(onClick === undefined ? {} : { onClick })}
            className={cn(
              inset ? "size-6 rounded-full" : "size-7 rounded-full",
              pressed === true && "bg-background text-foreground shadow-sm",
              pressed === false && "text-muted-foreground",
            )}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent side="top" className="flex items-center gap-2">
        {label}
        {shortcut === undefined ? null : <Kbd>{shortcut}</Kbd>}
      </TooltipContent>
    </Tooltip>
  );
}

/** A key in the hint line under the box, drawn as a small keycap. */
function HintKey({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-grid h-4 min-w-4 place-items-center rounded border border-border/70 px-1 font-sans text-[10px] leading-none">
      {children}
    </kbd>
  );
}
