// A text and Markdown editor (CodeMirror): its marks are drawn as you type, with buttons and keys for the common ones,
// and the finished page beside it. It loads only where a screen uses it.
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { Compartment, EditorState } from "@codemirror/state";
import {
  drawSelection,
  EditorView,
  type KeyBinding,
  keymap,
  placeholder as placeholderText,
} from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { cn, IconButton } from "@workstation/ui";
import {
  BoldIcon,
  CodeIcon,
  EyeIcon,
  HeadingIcon,
  ItalicIcon,
  LinkIcon,
  ListIcon,
  ListTodoIcon,
  QuoteIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { around, type Edit, startOfLines } from "./marks.ts";

export type EditorProps = {
  /** What is written in it, for those who hear it. */
  label: string;
  value: string;
  onChange(value: string): void;
  /** `markdown` if absent; `text` has no buttons and no page. */
  kind?: "markdown" | "text";
  placeholder?: string;
  readOnly?: boolean;
  /** Ctrl+S and Ctrl+Enter. */
  onSave?(): void;
  className?: string;
};

const colors = HighlightStyle.define([
  { tag: tags.heading1, fontSize: "1.5em", fontWeight: "600" },
  { tag: tags.heading2, fontSize: "1.25em", fontWeight: "600" },
  { tag: tags.heading, fontWeight: "600" },
  { tag: tags.strong, fontWeight: "600" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: tags.strikethrough, textDecoration: "line-through" },
  { tag: tags.link, color: "var(--info)" },
  { tag: tags.url, color: "var(--info)" },
  { tag: tags.monospace, fontFamily: "var(--app-mono-font)" },
  { tag: tags.quote, color: "var(--muted-foreground)" },
  { tag: tags.processingInstruction, color: "var(--muted-foreground)" },
]);

const look = EditorView.theme({
  "&": { height: "100%", fontSize: "14px" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "inherit", lineHeight: "1.65" },
  ".cm-content": { padding: "12px", caretColor: "var(--foreground)" },
  ".cm-cursor": { borderLeftColor: "var(--foreground)" },
  ".cm-placeholder": { color: "var(--muted-foreground)" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground":
    {
      background: "color-mix(in oklab, var(--primary) 25%, transparent)",
    },
});

/** Does one of the edits of marks.ts to what is selected. */
function apply(
  view: EditorView,
  edit: (text: string, from: number, to: number) => Edit,
): boolean {
  if (view.state.readOnly) return false;
  const { from, to } = view.state.selection.main;
  const { change, select } = edit(view.state.doc.toString(), from, to);
  view.dispatch({
    changes: change,
    selection: { anchor: select.from, head: select.to },
    scrollIntoView: true,
    userEvent: "input",
  });
  view.focus();
  return true;
}

const BUTTONS = [
  { label: "Heading", icon: HeadingIcon, edit: startOfLines("## ") },
  { label: "Bold", key: "Mod-b", icon: BoldIcon, edit: around("**") },
  { label: "Italic", key: "Mod-i", icon: ItalicIcon, edit: around("_") },
  { label: "Code", key: "Mod-e", icon: CodeIcon, edit: around("`") },
  {
    label: "Link",
    key: "Mod-Shift-k",
    icon: LinkIcon,
    edit: around("[", "](https://)"),
  },
  { label: "List", icon: ListIcon, edit: startOfLines("- ") },
  { label: "Tasks", icon: ListTodoIcon, edit: startOfLines("- [ ] ") },
  { label: "Quote", icon: QuoteIcon, edit: startOfLines("> ") },
] as const;

export function Editor({
  label,
  value,
  onChange,
  kind = "markdown",
  placeholder = "",
  readOnly = false,
  onSave,
  className,
}: EditorProps) {
  const place = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView>(null);
  const reading = useRef(new Compartment());
  const now = useRef({ onChange, onSave, value });
  now.current = { onChange, onSave, value };
  const [page, setPage] = useState(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: made once; what changes is told to it below
  useEffect(() => {
    if (place.current === null) return;
    const save = () => {
      now.current.onSave?.();
      return now.current.onSave !== undefined;
    };
    const keys: KeyBinding[] = [
      { key: "Mod-s", run: save, preventDefault: true },
      { key: "Mod-Enter", run: save },
      ...(kind === "text"
        ? []
        : BUTTONS.flatMap((button) =>
            "key" in button
              ? [
                  {
                    key: button.key,
                    run: (at: EditorView) => apply(at, button.edit),
                    preventDefault: true,
                  },
                ]
              : [],
          )),
    ];
    const made = new EditorView({
      parent: place.current,
      state: EditorState.create({
        doc: now.current.value,
        extensions: [
          history(),
          drawSelection(),
          EditorView.lineWrapping,
          EditorView.contentAttributes.of({
            "aria-label": label,
            spellcheck: "true",
          }),
          placeholderText(placeholder),
          keymap.of([
            ...keys,
            ...defaultKeymap,
            ...historyKeymap,
            indentWithTab,
          ]),
          ...(kind === "text"
            ? []
            : [
                markdown({ base: markdownLanguage }),
                syntaxHighlighting(colors),
              ]),
          look,
          reading.current.of(EditorState.readOnly.of(readOnly)),
          EditorView.updateListener.of((update) => {
            if (!update.docChanged) return;
            const text = update.state.doc.toString();
            if (text !== now.current.value) now.current.onChange(text);
          }),
        ],
      }),
    });
    view.current = made;
    return () => made.destroy();
  }, [kind]);

  // Changed from outside, such as by an agent: only the part that differs, so the cursor stays.
  useEffect(() => {
    const editor = view.current;
    if (editor === null) return;
    const has = editor.state.doc.toString();
    if (has === value) return;
    let from = 0;
    while (from < has.length && has[from] === value[from]) from += 1;
    let end = 0;
    while (
      end < Math.min(has.length, value.length) - from &&
      has[has.length - 1 - end] === value[value.length - 1 - end]
    )
      end += 1;
    editor.dispatch({
      changes: {
        from,
        to: has.length - end,
        insert: value.slice(from, value.length - end),
      },
    });
  }, [value]);
  useEffect(() => {
    view.current?.dispatch({
      effects: reading.current.reconfigure(EditorState.readOnly.of(readOnly)),
    });
  }, [readOnly]);

  return (
    <div className={cn("flex h-full min-h-0 flex-col", className)}>
      {kind === "text" ? null : (
        <div className="flex shrink-0 flex-wrap items-center gap-0.5 pb-1">
          {BUTTONS.map(({ label: name, icon: Icon, edit, ...button }) => (
            <IconButton
              key={name}
              label={name}
              shortcut={
                "key" in button
                  ? button.key
                      .replace("Mod", "Ctrl")
                      .replaceAll("-", "+")
                      .replace(/\w$/, (key) => key.toUpperCase())
                  : undefined
              }
              disabled={readOnly}
              onClick={() => view.current !== null && apply(view.current, edit)}
            >
              <Icon />
            </IconButton>
          ))}
          <span className="flex-1" />
          <IconButton
            label={page ? "Hide the page" : "Show the page"}
            aria-pressed={page}
            className={cn(page && "bg-muted")}
            onClick={() => setPage(!page)}
          >
            <EyeIcon />
          </IconButton>
        </div>
      )}
      <div className="flex min-h-0 flex-1 gap-4">
        <div
          ref={place}
          className="min-h-0 min-w-0 flex-1 overflow-hidden rounded-lg bg-muted/40"
        />
        {page && kind === "markdown" ? (
          <div className="prose-chat min-w-0 flex-1 overflow-y-auto px-2">
            <Markdown remarkPlugins={[remarkGfm]}>{value}</Markdown>
          </div>
        ) : null}
      </div>
    </div>
  );
}
