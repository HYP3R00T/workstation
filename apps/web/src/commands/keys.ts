// Key chords as text, such as "Mod+Shift+K". `Mod` is Cmd on macOS and Ctrl elsewhere, so one binding works on both.
// Chords come from physical key codes (`KeyK`), so they do not change with the keyboard layout or with Shift.

export type Platform = "mac" | "other";

const MODIFIERS = ["Mod", "Ctrl", "Alt", "Shift"] as const;

const CODE_NAMES: Record<string, string> = {
  Comma: ",",
  Period: ".",
  Slash: "/",
  Backslash: "\\",
  Semicolon: ";",
  Quote: "'",
  BracketLeft: "[",
  BracketRight: "]",
  Minus: "-",
  Equal: "=",
  Backquote: "`",
  Space: "Space",
  Enter: "Enter",
  NumpadEnter: "Enter",
  Escape: "Escape",
  Tab: "Tab",
  Backspace: "Backspace",
  Delete: "Delete",
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  Home: "Home",
  End: "End",
  PageUp: "PageUp",
  PageDown: "PageDown",
};

/** The key's own name from a `KeyboardEvent.code`, or undefined for a modifier or an unknown key. */
export function keyName(code: string): string | undefined {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^F\d{1,2}$/.test(code)) return code;
  return CODE_NAMES[code];
}

/**
 * Write a chord the one canonical way: modifiers in a fixed order, then the key, with `Mod` for the platform's
 * command key. "shift+mod+k" and "Mod+Shift+K" are the same chord. Throws on an empty or unknown chord.
 */
export function normalizeChord(chord: string, platform: Platform): string {
  const parts = chord
    .split("+")
    .map((part) => part.trim())
    .filter((part) => part !== "");
  const mods = new Set<string>();
  let key: string | undefined;
  for (const part of parts) {
    const lower = part.toLowerCase();
    if (lower === "mod" || lower === "cmdorctrl") mods.add("Mod");
    else if (lower === "cmd" || lower === "meta" || lower === "super") {
      mods.add(platform === "mac" ? "Mod" : "Meta");
    } else if (lower === "ctrl" || lower === "control") {
      mods.add(platform === "mac" ? "Ctrl" : "Mod");
    } else if (lower === "alt" || lower === "option") mods.add("Alt");
    else if (lower === "shift") mods.add("Shift");
    else if (key === undefined) {
      key = part.length === 1 ? part.toUpperCase() : part;
    } else throw new Error(`"${chord}" names two keys`);
  }
  if (key === undefined) throw new Error(`"${chord}" names no key`);
  const ordered = [...MODIFIERS, "Meta"].filter((mod) => mods.has(mod));
  return [...ordered, key].join("+");
}

export type KeyEventLike = {
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
};

/** The chord a key event makes, or undefined when only modifiers are down. */
export function chordFromEvent(
  event: KeyEventLike,
  platform: Platform,
): string | undefined {
  const key = keyName(event.code);
  if (key === undefined) return undefined;
  const parts: string[] = [];
  const mod = platform === "mac" ? event.metaKey : event.ctrlKey;
  if (mod) parts.push("Mod");
  if (platform === "mac" && event.ctrlKey) parts.push("Ctrl");
  if (event.altKey) parts.push("Alt");
  if (event.shiftKey) parts.push("Shift");
  if (platform !== "mac" && event.metaKey) parts.push("Meta");
  return [...parts, key].join("+");
}

/**
 * While typing in a text field, only chords with Mod, Ctrl or Alt are taken as commands, and of those not the
 * editing keys a text field needs (copy, paste, undo, select all, and so on). Other keys reach the field.
 */
export function isTypingKey(chord: string): boolean {
  const parts = chord.split("+");
  const key = parts[parts.length - 1] ?? "";
  const mods = parts.slice(0, -1);
  if (!mods.some((mod) => mod === "Mod" || mod === "Ctrl" || mod === "Alt")) {
    return true;
  }
  const editing = [
    "A",
    "C",
    "V",
    "X",
    "Z",
    "Y",
    "Left",
    "Right",
    "Up",
    "Down",
    "Backspace",
    "Delete",
    "Home",
    "End",
  ];
  return mods.length === 1 && mods[0] === "Mod" && editing.includes(key)
    ? true
    : mods.join("+") === "Mod+Shift" && key === "Z";
}

/** A chord for people to read: "⌘⇧K" on macOS, "Ctrl+Shift+K" elsewhere. */
export function displayChord(chord: string, platform: Platform): string {
  const parts = chord.split("+");
  if (platform === "mac") {
    const symbols: Record<string, string> = {
      Mod: "⌘",
      Ctrl: "⌃",
      Alt: "⌥",
      Shift: "⇧",
      Up: "↑",
      Down: "↓",
      Left: "←",
      Right: "→",
      Enter: "↩",
    };
    return parts.map((part) => symbols[part] ?? part).join("");
  }
  return parts.map((part) => (part === "Mod" ? "Ctrl" : part)).join("+");
}

export function currentPlatform(): Platform {
  return /Mac|iPhone|iPad/.test(globalThis.navigator?.platform ?? "")
    ? "mac"
    : "other";
}
