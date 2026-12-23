// The message box: grows with the text, sends with Enter (or Ctrl+Enter, by preference), and turns a leading "/"
// into a list of commands, a leading "#" into a list of agents, "$" into a list of skills and "@" into a list of the
// project's files and folders, to pick with the arrow keys (the list has a fixed height and scrolls). `#agent`, `$skill`
// and `@path` are drawn as marked words under the text; a path is always relative to the project's folder. A message
// that is only `#name` (or `#`) switches the agent without sending anything. Under it, "+" adds files, folders and commands on the left; the
// model on the right, beside the main button. The box stays typeable while the agent works. The main button follows
// `composerAction`: Send; Stop while the agent works and the box is empty; Steer (the default) or Queue once something
// is typed, with Stop kept beside it and Alt+Enter doing the other; Continue after a stopped or failed answer. Files
// come in from "+", a paste or a drop, and show above the text until sent.

import type {
  Attachments,
  ProjectPaths,
  SavedPrompts,
} from "@workstation/protocol";
import { cn, InputGroup, InputGroupAddon } from "@workstation/ui";
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { useCommands } from "@/commands/CommandProvider.tsx";
import { FolderChooser } from "@/components/FolderChooser.tsx";
import { DictateButton } from "@/features/media/DictateButton.tsx";
import { dropSelection, useSelection } from "@/features/studios/selection.ts";
import { read } from "@/lib/api.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import type { AgentRef } from "@/state/agents.ts";
import { usePreferences } from "@/state/preferences.tsx";
import { onPrefill, takePrefill } from "@/state/prefill.ts";
import type { SkillRef } from "@/state/skills.ts";
import { useHoldsFiles, useKeepTyped } from "@/state/typed.ts";
import { AddMenu } from "./AddMenu.tsx";
import { AttachedRow } from "./AttachedRow.tsx";
import { ComposerButtons } from "./ComposerButtons.tsx";
import { ComposerHint, type Mark } from "./ComposerHint.tsx";
import { mayFocusComposer, pageSurroundings } from "./composer-focus.ts";
import {
  type Attached,
  type AttachedFile,
  IMAGE_TYPES,
  MAX_ATTACHED,
  MAX_FILE_BYTES,
  MAX_IMAGE_BYTES,
  readFile,
  readImage,
} from "./composer-images.ts";
import { suggestionRows } from "./composer-options.ts";
import { composerAction, type WhenBusy } from "./composer-state.ts";
import { lonelyAgent, slashName, triggerAt } from "./composer-tokens.ts";
import { SuggestionList } from "./SuggestionList.tsx";
import { TokenInput, type TokenInputHandle } from "./TokenInput.tsx";

export function Composer({
  busy,
  onSend,
  onStop,
  onContinue,
  controls,
  blind = false,
  placeholder = "Message the agent",
  attachments = false,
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
  /** Files can be attached: from "+", a paste or a drop. */
  attachments?: boolean;
  /** Choices for the next message, at the right under the box: the model and its thinking level. */
  controls?: ReactNode;
  /** The model does not see pictures. */
  blind?: boolean;
  placeholder?: string;
  /** `steer` joins the work under way; without a mode, a message sent while busy waits for the answer. */
  onSend: (text: string, mode?: "steer", attachments?: Attachments) => void;
  onStop: () => Promise<string | undefined>;
  /** Given when the last answer stopped or failed and can go on: the empty box's main button continues it. */
  onContinue?: () => void;
}) {
  const [whenBusy, setWhenBusy] = useState<WhenBusy>("steer");
  const [draft, setDraft] = useState("");
  useKeepTyped(draft);
  const [highlight, setHighlight] = useState(0);
  const [problem, setProblem] = useState<string>();
  const [picking, setPicking] = useState(false);
  const [attached, setAttached] = useState<Attached[]>([]);
  const [files, setFiles] = useState<AttachedFile[]>([]);
  const [caret, setCaret] = useState(0);
  const [dismissed, setDismissed] = useState<number>();
  const [paths, setPaths] = useState<ProjectPaths>();
  const [focused, setFocused] = useState(false);
  const selection = useSelection();
  const preferences = usePreferences();
  const showHint = preferences.value("appearance.composerHint") !== false;
  // Appearance › Send with: Enter, or Ctrl+Enter (Cmd on a Mac) with Enter adding a line.
  const sendWithModifier =
    preferences.value("appearance.sendWith") === "mod-enter";
  const sendKey = sendWithModifier ? "Ctrl+Enter" : "Enter";
  const spellCheck = preferences.value("appearance.spellCheck") === true;
  const fileInput = useRef<HTMLInputElement>(null);
  /** Adds files to the message: pictures for the model to see, the rest as copies it can read. */
  const attach = async (chosen: Iterable<File>) => {
    const all = [...chosen];
    const pictures = all.filter((file) => IMAGE_TYPES.has(file.type));
    const others = all.filter((file) => !IMAGE_TYPES.has(file.type));
    const size = [...files, ...others].reduce(
      (sum, file) => sum + file.size,
      0,
    );
    if (pictures.some((file) => file.size > MAX_IMAGE_BYTES))
      return setProblem("Images must be under 15 MB.");
    if (size > MAX_FILE_BYTES)
      return setProblem("Files must be under 40 MB together.");
    if (
      attached.length + pictures.length > MAX_ATTACHED ||
      files.length + others.length > MAX_ATTACHED
    )
      return setProblem(`At most ${MAX_ATTACHED} at once.`);
    try {
      const [images, rest] = await Promise.all([
        Promise.all(pictures.map(readImage)),
        Promise.all(others.map(readFile)),
      ]);
      setAttached((current) => [...current, ...images]);
      setFiles((current) => [...current, ...rest]);
      setProblem(undefined);
    } catch {
      setProblem("That could not be read. A folder cannot be attached.");
    }
    setTimeout(() => box.current?.focus(), 0);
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
  const holds = attached.length + files.length > 0;
  useHoldsFiles(holds);
  // Text another page left for the next message box, such as Ask agent on a project's GitHub list.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `focusKey` is the trigger.
  useEffect(() => {
    const take = () => {
      const text = takePrefill();
      if (text === undefined) return;
      setDraft((current) =>
        current.trim() === "" ? text : `${text}\n\n${current}`,
      );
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
          .filter(({ command }) => applies(command));
  const prompts = useFetched<SavedPrompts>(
    typed === undefined ? undefined : "/api/saved-prompts",
  ).value?.prompts;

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
        void read<ProjectPaths>(
          `/api/paths?${pathScope}&query=${encodeURIComponent(pathQuery)}`,
        ).then((body) => {
          if (current && body !== undefined) setPaths(body);
        });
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
  const runSlash = (name: string) => {
    const command = registry.bySlash(name);
    if (command === undefined) return false;
    setDraft("");
    return run(command.id);
  };
  /** Puts `text` in the box, the caret after it; where it ends in a mark, its list opens. */
  const put = (text: string) => {
    setDraft(text);
    setCaret(text.length);
    setDismissed(undefined);
    setHighlight(0);
    setTimeout(() => {
      box.current?.focus();
      box.current?.setSelectionRange(text.length, text.length);
    }, 0);
  };
  const options = suggestionRows({
    valued,
    typed,
    suggestions,
    prompts: prompts ?? [],
    trigger,
    agents,
    activeAgent,
    skills,
    paths,
    setDraft,
    put,
    runSlash,
    switchAgent,
    replaceToken,
  });
  const noFolder =
    trigger?.kind === "path" &&
    (pathScope === undefined || paths?.root === undefined) &&
    (pathScope === undefined || paths !== undefined);
  const menuOpen = options.length > 0 || noFolder;
  const selected = Math.min(highlight, Math.max(options.length - 1, 0));
  /** Types a `$` or `@` at the end of the draft, which opens its list. */
  const startToken = (mark: "$" | "@") =>
    put(/(^|\s)$/.test(draft) ? `${draft}${mark}` : `${draft} ${mark}`);
  const action = composerAction({
    busy,
    hasDraft: draft.trim() !== "" || holds,
    canContinue: onContinue !== undefined,
    whenBusy,
  });
  const submit = (how: "send" | "steer" | "queue" = "send") => {
    const text = draft.trim();
    if (text === "" && !holds) return;
    // A slash name runs its command or puts in its prompt; anything else is a message.
    if (typed !== undefined && options[selected] !== undefined)
      return options[selected].choose();
    // `#name` or `#` alone switches the agent; a name no agent has is sent, so Core says so.
    const lonely = lonelyAgent(text);
    if (
      lonely !== undefined &&
      !holds &&
      onAgent !== undefined &&
      (lonely === "" ||
        agents.some((agent) => agent.name === lonely && agent.mode === "be"))
    ) {
      void switchAgent(lonely === "" ? null : lonely);
      return;
    }
    const carried: Attachments | undefined =
      holds || selection !== undefined
        ? {
            images: attached.map(({ mimeType, data }) => ({ mimeType, data })),
            files: files.map(({ name, data }) => ({ name, data })),
            ...(selection === undefined ? {} : { selection }),
          }
        : undefined;
    onSend(text, how === "steer" && busy ? "steer" : undefined, carried);
    setDraft("");
    setAttached([]);
    setFiles([]);
    dropSelection();
    setProblem(undefined);
  };
  const lastEscape = useRef(0);
  const stop = async () => {
    setProblem(await onStop());
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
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
      } else if (event.key === "Tab") {
        event.preventDefault();
        const row = options[selected];
        if (row?.complete === undefined) row?.choose();
        else setDraft(row.complete);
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
  /** A mark chosen from the hint or the "+" menu: puts it in the box and opens its list. */
  const chooseMark = (mark: Mark) =>
    mark === "$" || mark === "@" ? startToken(mark) : put(mark);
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
          if (attachments && event.dataTransfer.types.includes("Files"))
            event.preventDefault();
        }}
        onDrop={(event) => {
          if (!attachments || event.dataTransfer.files.length === 0) return;
          event.preventDefault();
          void attach(event.dataTransfer.files);
        }}
      >
        {menuOpen ? (
          <SuggestionList
            label={
              valued !== undefined
                ? valued.command.title
                : typed !== undefined
                  ? "Commands and prompts"
                  : trigger?.kind === "agent"
                    ? "Agents"
                    : trigger?.kind === "skill"
                      ? "Skills"
                      : "Files and folders"
            }
            root={trigger?.kind === "path" ? paths?.root : undefined}
            noFolder={noFolder}
            options={options}
            selected={selected}
            onHighlight={setHighlight}
          />
        ) : null}
        <InputGroup
          // The send button is disabled while the box is empty; that must not dim the whole box.
          // A soft card, not a form field: focus brightens its edge instead of drawing a ring.
          className="rounded-2xl border-border/70 bg-card shadow-[0_6px_24px_rgb(0_0_0/0.18)] has-[[data-slot=input-group-control]:focus-visible]:border-foreground/25! has-[[data-slot=input-group-control]:focus-visible]:ring-0! has-disabled:[&:not(:has([popover]_:disabled))]:bg-card! has-disabled:[&:not(:has([popover]_:disabled))]:opacity-100! dark:bg-card dark:has-disabled:[&:not(:has([popover]_:disabled))]:bg-card!"
        >
          <AttachedRow
            images={attached}
            files={files}
            selection={selection}
            onRemoveSelection={dropSelection}
            onRemoveImage={(index) =>
              setAttached((current) => current.filter((_, at) => at !== index))
            }
            onRemoveFile={(index) =>
              setFiles((current) => current.filter((_, at) => at !== index))
            }
          />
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
                if (!attachments || event.clipboardData.files.length === 0)
                  return;
                // Copied text can come with a picture of itself: the text is meant.
                if (event.clipboardData.getData("text/plain") !== "") return;
                event.preventDefault();
                void attach(event.clipboardData.files);
              }}
              className="max-h-60 min-h-[2.75rem] w-full overflow-y-auto px-4 pt-3 pb-1 text-(length:--chat-text) leading-relaxed break-words whitespace-pre-wrap outline-none data-[empty=true]:before:pointer-events-none data-[empty=true]:before:text-muted-foreground data-[empty=true]:before:content-[attr(data-placeholder)]"
            />
          </div>
          <InputGroupAddon
            align="block-end"
            className="cursor-default gap-1 px-2.5 pb-2.5 font-normal"
          >
            <AddMenu
              upload={attachments}
              paths={pathScope !== undefined}
              agents={agents.length > 0}
              draft={draft}
              onFiles={() => setPicking(true)}
              onUpload={() => fileInput.current?.click()}
              onChoose={chooseMark}
            />
            <div className="flex-1" />
            {blind && attached.length > 0 && problem === undefined ? (
              <span role="status" className="text-xs text-warning">
                This model can't see pictures.
              </span>
            ) : null}
            {problem !== undefined ? (
              <span role="alert" className="text-xs text-destructive">
                {problem}
              </span>
            ) : null}
            {controls}
            <DictateButton onText={insert} onProblem={setProblem} />
            <ComposerButtons
              action={action}
              busy={busy}
              whenBusy={whenBusy}
              sendKey={sendKey}
              onWhenBusy={setWhenBusy}
              onStop={() => void stop()}
              onContinue={onContinue}
            />
          </InputGroupAddon>
        </InputGroup>
        {showHint ? (
          <ComposerHint
            lit={hint}
            paths={pathScope !== undefined}
            agents={agents.length > 0}
            onChoose={chooseMark}
          />
        ) : null}
      </form>
      <input
        ref={fileInput}
        type="file"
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
