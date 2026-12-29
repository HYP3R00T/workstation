// The message box's content as DOM: built from the text and its tokens, and read back as text and caret positions. The box
// is an editable element whose children are text and token chips; the text is the only truth, and the chips are rebuilt
// from it whenever it changes. A chip is a span holding an icon (not editable, not text), the characters it hides (the `$`,
// `@`, `#` and quotes, kept in the text but not shown) and the visible label. A link chip is one unit: its text is in
// `data-text` and its label is not editable, so the browser moves over it, selects it and deletes it as a whole.

import {
  iconMarkup,
  TOKEN_CLASS,
  TOKEN_ICON_CLASS,
} from "@/features/conversation/chat/mentions/token-icons.tsx";
import {
  findTokens,
  type TokenContext,
  type TokenMatch,
} from "@/features/conversation/chat/mentions/tokens.ts";

const HIDDEN_CLASS = "hidden";

function span(className: string, text?: string): HTMLSpanElement {
  const element = document.createElement("span");
  element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function iconElement(key: string): HTMLSpanElement {
  const icon = span(TOKEN_ICON_CLASS);
  icon.contentEditable = "false";
  icon.dataset.icon = "";
  icon.innerHTML = iconMarkup(key);
  return icon;
}

function chip(text: string, token: TokenMatch): HTMLSpanElement {
  const word = text.slice(token.start, token.end);
  const element = span(TOKEN_CLASS);
  // A chip names a skill, an agent or a path: never underlined as a misspelling.
  element.spellcheck = false;
  element.dataset.token = token.kind;
  element.title = token.title;
  element.append(iconElement(token.icon));
  if (token.atomic) {
    element.contentEditable = "false";
    element.dataset.text = word;
    if (token.href !== undefined) element.dataset.href = token.href;
    element.append(document.createTextNode(token.label));
    return element;
  }
  if (token.prefix > 0)
    element.append(span(HIDDEN_CLASS, word.slice(0, token.prefix)));
  element.append(
    document.createTextNode(
      word.slice(token.prefix, word.length - token.suffix),
    ),
  );
  if (token.suffix > 0)
    element.append(span(HIDDEN_CLASS, word.slice(word.length - token.suffix)));
  return element;
}

/** The nodes for `text`: plain text between chips, and a line break after a final newline (which would not show). */
function buildNodes(text: string, tokens: readonly TokenMatch[]): Node[] {
  const nodes: Node[] = [];
  let at = 0;
  for (const token of tokens) {
    if (token.start > at)
      nodes.push(document.createTextNode(text.slice(at, token.start)));
    nodes.push(chip(text, token));
    at = token.end;
  }
  if (at < text.length) nodes.push(document.createTextNode(text.slice(at)));
  if (text.endsWith("\n")) nodes.push(document.createElement("br"));
  return nodes;
}

/** Puts `text` into `root` and returns its tokens. */
export function render(
  root: HTMLElement,
  text: string,
  context: TokenContext,
): TokenMatch[] {
  const tokens = findTokens(text, context);
  root.replaceChildren(...buildNodes(text, tokens));
  root.dataset.empty = text === "" ? "true" : "false";
  return tokens;
}

/** The HTML `text` would be shown as, to tell whether the box already shows it. */
export function expectedHtml(
  text: string,
  context: TokenContext,
): { html: string; tokens: TokenMatch[] } {
  const holder = document.createElement("div");
  const tokens = findTokens(text, context);
  holder.append(...buildNodes(text, tokens));
  return { html: holder.innerHTML, tokens };
}

function isIcon(node: Node): boolean {
  return node instanceof HTMLElement && node.dataset.icon !== undefined;
}

function atomicText(node: Node): string | undefined {
  return node instanceof HTMLElement ? node.dataset.text : undefined;
}

/** How many characters of the message `node` stands for. */
function lengthOf(node: Node): number {
  if (node instanceof Text) return node.data.length;
  if (isIcon(node) || node instanceof HTMLBRElement) return 0;
  const atomic = atomicText(node);
  if (atomic !== undefined) return atomic.length;
  let total = 0;
  for (const child of node.childNodes) total += lengthOf(child);
  return total;
}

/** The message as text. */
export function readText(root: Node): string {
  let out = "";
  const visit = (node: Node) => {
    if (node instanceof Text) out += node.data;
    else if (isIcon(node) || node instanceof HTMLBRElement) return;
    else {
      const atomic = atomicText(node);
      if (atomic !== undefined) out += atomic;
      else for (const child of node.childNodes) visit(child);
    }
  };
  visit(root);
  return out;
}

/** The index in the message of a DOM position. A position inside a link chip counts as just before it. */
export function indexOf(root: Node, container: Node, offset: number): number {
  let total = 0;
  const walk = (node: Node): boolean => {
    if (atomicText(node) !== undefined && node.contains(container)) {
      if (node === container && offset > 0) total += lengthOf(node);
      return true;
    }
    if (node === container) {
      if (node instanceof Text) total += offset;
      else
        for (let i = 0; i < offset; i++)
          total += lengthOf(node.childNodes[i] as Node);
      return true;
    }
    if (node instanceof Text || isIcon(node)) {
      total += lengthOf(node);
      return false;
    }
    if (atomicText(node) !== undefined) {
      total += lengthOf(node);
      return false;
    }
    for (const child of node.childNodes) if (walk(child)) return true;
    return false;
  };
  walk(root);
  return total;
}

/** The DOM position for an index in the message: the visible text where there is one, else before or after a chip. */
export function locate(root: Node, index: number): [Node, number] {
  let rest = index;
  const find = (parent: Node): [Node, number] | undefined => {
    const children = [...parent.childNodes];
    for (let i = 0; i < children.length; i++) {
      const child = children[i] as Node;
      const length = lengthOf(child);
      if (child instanceof Text) {
        if (rest <= length) return [child, rest];
        rest -= length;
      } else if (isIcon(child) || child instanceof HTMLBRElement) {
      } else if (atomicText(child) !== undefined) {
        if (rest === 0) return [parent, i];
        if (rest <= length) return [parent, i + 1];
        rest -= length;
      } else if (parent === root) {
        // A chip with editable text: before it, or inside it.
        if (rest === 0) return [parent, i];
        if (rest <= length) {
          const inside = find(child);
          if (inside !== undefined) return inside;
          return [parent, i + 1];
        }
        rest -= length;
      } else {
        // The characters a chip hides are passed over, so a position is shown beside the visible text.
        rest -= length;
      }
    }
    return undefined;
  };
  return find(root) ?? [root, root.childNodes.length];
}

/** The selection as indices into the message, when it is inside `root`. */
export function readSelection(
  root: HTMLElement,
): { start: number; end: number; backward: boolean } | undefined {
  const selection = window.getSelection();
  if (
    selection === null ||
    selection.rangeCount === 0 ||
    selection.anchorNode === null ||
    selection.focusNode === null ||
    !root.contains(selection.anchorNode) ||
    !root.contains(selection.focusNode)
  )
    return undefined;
  const anchor = indexOf(root, selection.anchorNode, selection.anchorOffset);
  const focus = indexOf(root, selection.focusNode, selection.focusOffset);
  return {
    start: Math.min(anchor, focus),
    end: Math.max(anchor, focus),
    backward: focus < anchor,
  };
}

/** Selects the characters from `start` to `end`. */
export function writeSelection(
  root: HTMLElement,
  start: number,
  end: number,
): void {
  const selection = window.getSelection();
  if (selection === null) return;
  const [startNode, startOffset] = locate(root, start);
  if (start === end) {
    selection.setBaseAndExtent(startNode, startOffset, startNode, startOffset);
    return;
  }
  const [endNode, endOffset] = locate(root, end);
  selection.setBaseAndExtent(startNode, startOffset, endNode, endOffset);
}
