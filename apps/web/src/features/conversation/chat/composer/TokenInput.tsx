// The message box: an editable element that shows the text with its tokens (skills, agents, paths, links) as chips with
// real padding and an icon, in place of a plain textarea with a coloured layer behind it. The text stays one plain string
// (`value`); the chips are rebuilt from it after every change. Typing, the caret, selection and the keyboard are the
// browser's own; what it does not do right for a message box is done here: line breaks, pasting plain text, copying a chip
// as its text, undo and redo (the browser's undo cannot follow a rebuilt page), and Backspace and Delete next to the
// characters a chip hides. While an input method is composing nothing is rebuilt.
import {
  type ClipboardEvent,
  type ComponentProps,
  type KeyboardEvent,
  type Ref,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
} from "react";
import { findTokens } from "@/features/conversation/chat/mentions/tokens.ts";
import {
  expectedHtml,
  readSelection,
  readText,
  render,
  writeSelection,
} from "./token-dom.ts";

/** What the message box offers the code around it, in the shape of the textarea it replaced. */
export type TokenInputHandle = {
  element: HTMLDivElement | null;
  focus: (options?: FocusOptions) => void;
  /** The start of the selection, as an index into the text. */
  readonly selectionStart: number;
  setSelectionRange: (start: number, end: number) => void;
};

type Snapshot = { value: string; start: number; end: number };

const COALESCE_MS = 800;

export function TokenInput({
  ref,
  value,
  onValueChange,
  onCaretChange,
  skills,
  agents,
  placeholder,
  className,
  onKeyDown,
  onPaste,
  spellCheck = false,
  ...rest
}: Omit<
  ComponentProps<"div">,
  "ref" | "onChange" | "children" | "contentEditable"
> & {
  ref?: Ref<TokenInputHandle>;
  value: string;
  onValueChange: (value: string) => void;
  onCaretChange: (caret: number) => void;
  skills: ReadonlySet<string>;
  agents: ReadonlySet<string>;
  placeholder?: string;
}) {
  const root = useRef<HTMLDivElement>(null);
  /** The text as the box last had it; a `value` that differs came from outside. */
  const text = useRef("");
  const composing = useRef(false);
  /** The end of a word being typed, kept from becoming a token until the caret leaves it. */
  const hold = useRef(-1);
  const before = useRef<Snapshot>({ value: "", start: 0, end: 0 });
  const undo = useRef<Snapshot[]>([]);
  const redo = useRef<Snapshot[]>([]);
  const last = useRef({ type: "", at: 0 });
  /** The kind of change the browser is about to make. */
  const pending = useRef("");
  const names = useRef({ skills, agents });
  names.current = { skills, agents };
  const onValue = useRef(onValueChange);
  onValue.current = onValueChange;
  const onCaret = useRef(onCaretChange);
  onCaret.current = onCaretChange;

  const context = useCallback(
    () => ({ ...names.current, hold: hold.current }),
    [],
  );

  /** Shows `text` in the box when the box does not show it yet, keeping the selection where it was. */
  const refresh = useCallback(() => {
    const element = root.current;
    if (element === null || composing.current) return;
    const shown = expectedHtml(text.current, context());
    const empty = text.current === "" ? "true" : "false";
    if (element.innerHTML === shown.html && element.dataset.empty === empty)
      return;
    const selection = readSelection(element);
    render(element, text.current, context());
    if (selection !== undefined && document.activeElement === element)
      writeSelection(element, selection.start, selection.end);
  }, [context]);

  const snapshot = (): Snapshot => {
    const element = root.current;
    const selection = element === null ? undefined : readSelection(element);
    return {
      value: text.current,
      start: selection?.start ?? text.current.length,
      end: selection?.end ?? text.current.length,
    };
  };

  const remember = (from: Snapshot, type: string) => {
    const now = Date.now();
    const typing =
      type === "insertText" &&
      last.current.type === "insertText" &&
      now - last.current.at < COALESCE_MS;
    if (!typing) {
      undo.current.push(from);
      if (undo.current.length > 200) undo.current.shift();
    }
    redo.current = [];
    last.current = { type, at: now };
  };

  /** Makes `next` the text, with the caret at `start` to `end`. */
  const apply = (next: string, start: number, end = start) => {
    const element = root.current;
    if (element === null) return;
    hold.current = -1;
    text.current = next;
    render(element, next, context());
    writeSelection(element, start, end);
    onValue.current(next);
    onCaret.current(start);
  };

  /** A change that is not the browser's own: `next` replaces the text, and the caret goes to `at`. */
  const edit = (next: string, at: number, type = "edit") => {
    remember(snapshot(), type);
    apply(next, at);
  };

  const insert = (inserted: string, type: string) => {
    const element = root.current;
    const selection = element === null ? undefined : readSelection(element);
    const start = selection?.start ?? text.current.length;
    const end = selection?.end ?? start;
    edit(
      `${text.current.slice(0, start)}${inserted}${text.current.slice(end)}`,
      start + inserted.length,
      type,
    );
  };

  const step = (from: Snapshot[], to: Snapshot[]) => {
    const target = from.pop();
    if (target === undefined) return;
    to.push(snapshot());
    last.current = { type: "history", at: 0 };
    apply(target.value, target.start, target.end);
  };

  /** Takes in what the browser changed: reads the text and caret, and rebuilds the chips if they changed. */
  const sync = () => {
    const element = root.current;
    if (element === null || composing.current) return;
    const next = readText(element);
    const selection = readSelection(element);
    if (next !== text.current) {
      remember(before.current, pending.current);
      text.current = next;
      hold.current =
        pending.current === "insertText" &&
        selection !== undefined &&
        selection.start === selection.end
          ? selection.start
          : -1;
      refresh();
      onValue.current(next);
    } else refresh();
    onCaret.current(selection?.start ?? next.length);
  };
  // Native listeners: React's `onBeforeInput` is not the browser's.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the handlers read refs, not state
  useEffect(() => {
    const element = root.current;
    if (element === null) return;
    const listener = (raw: Event) => {
      const event = raw as InputEvent;
      if (event.isComposing) {
        pending.current = "composition";
        return;
      }
      const type = event.inputType;
      if (type.startsWith("format")) {
        event.preventDefault();
      } else if (type === "historyUndo") {
        event.preventDefault();
        step(undo.current, redo.current);
      } else if (type === "historyRedo") {
        event.preventDefault();
        step(redo.current, undo.current);
      } else if (type === "insertParagraph" || type === "insertLineBreak") {
        event.preventDefault();
        insert("\n", "insertText");
      } else if (
        type === "insertFromPaste" ||
        type === "insertFromDrop" ||
        type === "insertFromYank" ||
        type === "insertReplacementText" ||
        type === "insertFromPasteAsQuotation"
      ) {
        event.preventDefault();
        const pasted = (
          event.dataTransfer?.getData("text/plain") ?? ""
        ).replace(/\r\n?/g, "\n");
        if (pasted !== "") insert(pasted, "paste");
      } else {
        pending.current = type;
        before.current = snapshot();
      }
    };
    element.addEventListener("beforeinput", listener);
    return () => element.removeEventListener("beforeinput", listener);
  }, []);

  // The caret: tell the owner where it is, and let a word that was being typed become a token once the caret leaves it.
  useEffect(() => {
    const listener = () => {
      const element = root.current;
      if (element === null || composing.current) return;
      const selection = readSelection(element);
      if (selection === undefined) return;
      onCaret.current(selection.start);
      if (
        hold.current >= 0 &&
        !(selection.start === hold.current && selection.end === hold.current)
      ) {
        hold.current = -1;
        refresh();
      }
    };
    document.addEventListener("selectionchange", listener);
    return () => document.removeEventListener("selectionchange", listener);
  }, [refresh]);

  // A `value` from outside (cleared after sending, a chosen suggestion) replaces the text; the names changing (skills
  // loaded) only rebuilds the chips.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `skills` and `agents` are new sets on every render of the owner; their contents are what matter
  useLayoutEffect(() => {
    const element = root.current;
    if (element === null) return;
    if (value !== text.current) {
      if (value === "") {
        undo.current = [];
        redo.current = [];
      } else remember(snapshot(), "outside");
      text.current = value;
      hold.current = -1;
      render(element, value, context());
      if (document.activeElement === element)
        writeSelection(element, value.length, value.length);
    } else refresh();
  }, [value, [...skills].join("\n"), [...agents].join("\n")]);

  useImperativeHandle(ref, () => ({
    get element() {
      return root.current;
    },
    focus: (options) => root.current?.focus(options),
    get selectionStart() {
      const element = root.current;
      return (
        (element === null ? undefined : readSelection(element)?.start) ??
        text.current.length
      );
    },
    setSelectionRange: (start, end) => {
      const element = root.current;
      if (element !== null) writeSelection(element, start, end);
    },
  }));

  const keyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const modifier = event.ctrlKey || event.metaKey;
    if (!event.nativeEvent.isComposing) {
      const key = event.key.toLowerCase();
      if (modifier && !event.altKey && (key === "z" || key === "y")) {
        event.preventDefault();
        if (key === "y" || event.shiftKey) step(redo.current, undo.current);
        else step(undo.current, redo.current);
        return;
      }
      if (
        (event.key === "Backspace" || event.key === "Delete") &&
        !modifier &&
        !event.altKey &&
        !event.shiftKey &&
        root.current !== null
      ) {
        const selection = readSelection(root.current);
        if (selection !== undefined && selection.start === selection.end) {
          const caret = selection.start;
          const cut = (from: number, to: number) => {
            event.preventDefault();
            edit(
              `${text.current.slice(0, from)}${text.current.slice(to)}`,
              from,
              "delete",
            );
          };
          for (const token of findTokens(text.current, {
            skills: names.current.skills,
            agents: names.current.agents,
          })) {
            if (token.atomic) continue;
            if (event.key === "Backspace") {
              // Backspace just after the shown label's start removes the hidden sign (the chip becomes plain text).
              if (token.prefix > 0 && caret === token.start + token.prefix)
                return cut(token.start, caret);
              if (token.suffix > 0 && caret === token.end)
                return cut(
                  token.end - token.suffix - 1,
                  token.end - token.suffix,
                );
            } else {
              if (token.prefix > 0 && caret === token.start)
                return cut(token.start, token.start + token.prefix);
              if (token.suffix > 0 && caret === token.end - token.suffix)
                return cut(token.end - token.suffix, token.end);
            }
          }
        }
      }
    }
    onKeyDown?.(event);
  };

  const copy = (event: ClipboardEvent<HTMLDivElement>, cutting: boolean) => {
    const element = root.current;
    const selection = element === null ? undefined : readSelection(element);
    if (selection === undefined || selection.start === selection.end) return;
    // The text, with every sign and address in it, not what is shown.
    event.clipboardData.setData(
      "text/plain",
      text.current.slice(selection.start, selection.end),
    );
    event.preventDefault();
    if (cutting)
      edit(
        `${text.current.slice(0, selection.start)}${text.current.slice(selection.end)}`,
        selection.start,
        "delete",
      );
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: a message box with chips in it cannot be a textarea
    <div
      {...rest}
      ref={root}
      role="textbox"
      tabIndex={0}
      aria-multiline="true"
      contentEditable
      suppressContentEditableWarning
      spellCheck={spellCheck}
      translate="no"
      data-placeholder={placeholder}
      data-empty="true"
      className={className}
      onKeyDown={keyDown}
      onPaste={onPaste}
      onInput={() => sync()}
      onCopy={(event) => copy(event, false)}
      onCut={(event) => copy(event, true)}
      onCompositionStart={() => {
        composing.current = true;
        pending.current = "composition";
        before.current = snapshot();
      }}
      onCompositionEnd={() => {
        composing.current = false;
        sync();
      }}
      onBlur={() => {
        if (hold.current >= 0) {
          hold.current = -1;
          refresh();
        }
      }}
    />
  );
}
