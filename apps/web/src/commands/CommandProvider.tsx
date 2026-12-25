// Puts the command system in the page: the registry, the context keys, the key listener and the palette's state.
// Every way to reach a command (palette, slash name, key, a button) ends in `run(id)`.
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import {
  type ActiveRule,
  effectiveRules,
  type KeyRule,
  resolveKey,
} from "./bindings.ts";
import { ContextKeys } from "./context-keys.ts";
import {
  chordFromEvent,
  currentPlatform,
  displayChord,
  isTypingKey,
  type Platform,
} from "./keys.ts";
import { type Command, CommandRegistry } from "./registry.ts";
import { type Context, type ContextValue, holds } from "./when.ts";

export type Commands = {
  registry: CommandRegistry;
  keys: ContextKeys;
  platform: Platform;
  /** The key rules in effect: defaults, then studios', then the user's. */
  rules: ActiveRule[];
  userRules: readonly KeyRule[];
  /** Run a command by ID if it applies here. Returns whether it ran. */
  run(id: string, args?: unknown): boolean;
  /** Whether a command applies in the current context. */
  applies(command: Command, context?: Context): boolean;
  paletteOpen: boolean;
  setPaletteOpen(open: boolean): void;
};

const CommandsContext = createContext<Commands | undefined>(undefined);

export function useCommands(): Commands {
  const commands = useContext(CommandsContext);
  if (commands === undefined) {
    throw new Error("useCommands needs a <CommandProvider> around it.");
  }
  return commands;
}

/** The current context keys, re-rendering when they change. */
export function useContextValues(): Context {
  const { keys } = useCommands();
  return useSyncExternalStore(
    (listener) => keys.subscribe(listener),
    () => keys.snapshot(),
  );
}

/** Set a context key while the calling component is mounted. */
export function useContextKey(key: string, value: ContextValue): void {
  const { keys } = useCommands();
  useEffect(() => {
    keys.set(key, value);
  }, [keys, key, value]);
  useEffect(() => () => keys.delete(key), [keys, key]);
}

/** Register commands while the calling component is mounted. Pass a stable list (useMemo). */
export function useRegisterCommands(commands: readonly Command[]): void {
  const { registry } = useCommands();
  useEffect(() => registry.register(...commands), [registry, commands]);
}

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLInputElement &&
      !["checkbox", "radio", "button", "submit", "range"].includes(
        target.type,
      )) ||
    target instanceof HTMLSelectElement
  );
}

/** The `focus` context key comes from the focused element's `data-focus` attribute, such as "chatInput". */
function focusName(target: EventTarget | null): string {
  if (!(target instanceof HTMLElement)) return "none";
  return target.closest<HTMLElement>("[data-focus]")?.dataset.focus ?? "none";
}

const NO_RULES: readonly KeyRule[] = [];

export function CommandProvider({
  userRules = NO_RULES,
  children,
}: {
  /** The user's own key rules, from Preferences. */
  userRules?: readonly KeyRule[] | undefined;
  children: ReactNode;
}) {
  const [registry] = useState(() => new CommandRegistry());
  const [keys] = useState(() => new ContextKeys());
  const [platform] = useState(currentPlatform);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const commands = useSyncExternalStore(
    (listener) => registry.subscribe(listener),
    () => registry.snapshot(),
  );

  const rules = useMemo(
    () =>
      effectiveRules(
        [
          {
            layer: "default",
            rules: commands.flatMap((command) =>
              (command.keys ?? []).map((key) => ({
                ...key,
                command: command.id,
              })),
            ),
          },
          { layer: "user", rules: userRules },
        ],
        platform,
      ),
    [commands, userRules, platform],
  );

  const applies = useCallback(
    (command: Command, context: Context = keys.snapshot()) => {
      try {
        return holds(command.when, context);
      } catch {
        return false;
      }
    },
    [keys],
  );

  const run = useCallback(
    (id: string, args?: unknown) => {
      const command = registry.get(id);
      if (command === undefined || !applies(command)) return false;
      void Promise.resolve(command.run(args)).catch((error: unknown) =>
        console.error(`command ${id} failed`, error),
      );
      return true;
    },
    [registry, applies],
  );

  useEffect(() => {
    keys.set("platform", platform);
    keys.set("paletteOpen", paletteOpen);
  }, [keys, platform, paletteOpen]);

  useEffect(() => {
    const onFocus = (event: FocusEvent) =>
      keys.set("focus", focusName(event.target));
    const onBlur = () => keys.set("focus", "none");
    document.addEventListener("focusin", onFocus);
    document.addEventListener("focusout", onBlur);
    return () => {
      document.removeEventListener("focusin", onFocus);
      document.removeEventListener("focusout", onBlur);
    };
  }, [keys]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.repeat) return;
      // The Keyboard tab is recording a new key: let it have every key.
      if (keys.snapshot().recordingKeys === true) return;
      const chord = chordFromEvent(event, platform);
      if (chord === undefined) return;
      // Escape in an open menu, list or popover closes that first, not the page behind it.
      if (
        chord === "Escape" &&
        document.querySelector(
          '[role="menu"]:not([data-closed]), [role="listbox"]:not([data-closed]), [data-slot="popover-content"]:not([data-closed])',
        ) !== null
      )
        return;
      const rule = resolveKey(chord, rules, keys.snapshot());
      if (rule === undefined) return;
      const command = registry.get(rule.command);
      if (command === undefined || !applies(command)) return;
      if (
        isEditable(event.target) &&
        isTypingKey(chord) &&
        command.worksWhileTyping !== true
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      run(command.id);
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () =>
      window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [platform, rules, keys, registry, applies, run]);

  const value = useMemo<Commands>(
    () => ({
      registry,
      keys,
      platform,
      rules,
      userRules,
      run,
      applies,
      paletteOpen,
      setPaletteOpen,
    }),
    [registry, keys, platform, rules, userRules, run, applies, paletteOpen],
  );
  return (
    <CommandsContext.Provider value={value}>
      {children}
    </CommandsContext.Provider>
  );
}

/** The keys a command is bound to now, for showing next to it. */
export function keysFor(id: string, rules: readonly ActiveRule[]): string[] {
  return rules.filter((rule) => rule.command === id).map((rule) => rule.key);
}

/** A command's first key, written for display, or undefined when it has none. */
export function useShortcut(id: string): string | undefined {
  const { rules, platform } = useCommands();
  const key = keysFor(id, rules)[0];
  return key === undefined ? undefined : displayChord(key, platform);
}
