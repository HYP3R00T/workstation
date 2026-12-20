// Appearance's preview: the app, small, beside its settings, with a rail of only what Appearance changes. Home shows
// the scene, the greeting and cards whose colours carry the theme and accent; Interface shows the fonts and how
// conversations read. Its pages scroll inside it like the real ones. Scrolling the settings opens the page that shows
// the section in view, and the rail opens either. A theme, accent or font the pointer rests on is drawn inside
// the preview only, from its own tokens, so nothing else on screen changes until it is picked.
import { type Theme, themeTokens } from "@workstation/protocol/themes";
import { cn, Hint, StatusIcon } from "@workstation/ui";
import {
  ArrowUpIcon,
  FolderIcon,
  HomeIcon,
  PlusIcon,
  TypeIcon,
} from "lucide-react";
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { MarkdownCode } from "@/features/chat/Markdown.tsx";
import { greetingText, useHome } from "@/features/home/home.ts";
import { dayAndTime, Scene, type SceneId } from "@/features/home/Scene.tsx";
import { usePreferences } from "@/features/preferences/use-preferences.tsx";
import { DEFAULT_FONT, type FontChoice, useFonts } from "./fonts.ts";

export type PreviewPart = "theme" | "fonts" | "home" | "reading";
type Page = "home" | "interface";

/** What the pointer rests on: a theme (with the accent applied), or a font, tried in the preview only. */
type Trying = {
  theme?: Theme | undefined;
  font?: FontChoice | undefined;
  /** What is tried, when it is not the theme's name, such as an accent. */
  label?: string | undefined;
};

let trying: Trying = {};
const listeners = new Set<() => void>();

/** Shows a theme or font in the preview until it is cleared with an empty object. */
export function tryInPreview(next: Trying): void {
  trying = next;
  for (const listener of listeners) listener();
}

function useTrying(): Trying {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => trying,
  );
}

/** The page that shows a section best. */
const PAGE_OF: Record<PreviewPart, Page> = {
  theme: "home",
  fonts: "interface",
  home: "home",
  reading: "interface",
};

/** The interface and code fonts set in Appearance, or the one tried in its place. */
function useShownFonts(tried: FontChoice | undefined) {
  const preferences = usePreferences();
  const ui = useFonts("ui");
  const code = useFonts("code");
  const pick = (kind: "ui" | "code", list: FontChoice[]) => {
    if (tried?.kind === kind) return tried;
    const id = String(
      preferences.value(
        kind === "ui" ? "appearance.uiFont" : "appearance.codeFont",
      ) ?? DEFAULT_FONT[kind],
    );
    return list.find((font) => font.id === id) ?? list[0];
  };
  return { ui: pick("ui", ui), code: pick("code", code) };
}

const RAIL: { id: Page; label: string; icon: ReactNode }[] = [
  { id: "home", label: "Home", icon: <HomeIcon /> },
  { id: "interface", label: "Interface", icon: <TypeIcon /> },
];

export function MiniApp({
  theme,
  part,
  nickname,
  assistant,
}: {
  /** The theme on screen, drawn unless another is being tried. */
  theme: Theme;
  /** The section in view, which picks the page. */
  part: PreviewPart;
  nickname: string | undefined;
  assistant: string;
}) {
  const { theme: tried, font, label } = useTrying();
  const shown = tried ?? theme;
  const fonts = useShownFonts(font);
  const [page, setPage] = useState<Page>(PAGE_OF[part]);
  useEffect(() => setPage(PAGE_OF[part]), [part]);
  const style = {
    ...Object.fromEntries(
      Object.entries(themeTokens(shown)).map(([name, value]) => [
        `--${name}`,
        value,
      ]),
    ),
    colorScheme: shown.mode,
    fontFamily: fonts.ui?.family,
    // The code block reads the app's mono font variable, so a tried code font reaches it here.
    "--app-mono-font": fonts.code?.family,
    "--font-mono": fonts.code?.family,
  } as CSSProperties;
  const note =
    tried !== undefined
      ? `Trying ${label ?? tried.name}`
      : font !== undefined
        ? `Trying ${font.name}`
        : shown.name;
  const initial = (nickname?.trim()[0] ?? "Y").toUpperCase();
  return (
    <figure aria-label="Preview" className="flex h-full min-h-0 flex-col gap-2">
      <figcaption className="flex h-5 shrink-0 items-center gap-2 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">Preview</span>
        <span className="truncate">{note}</span>
      </figcaption>
      <div
        style={style}
        data-theme-scope=""
        className="@container flex min-h-0 flex-1 overflow-hidden rounded-xl bg-sidebar text-foreground ring-1 ring-border"
      >
        <nav
          aria-label="Preview areas"
          className="flex w-11 shrink-0 flex-col items-center gap-1 border-border/70 border-r bg-sidebar py-2"
        >
          {RAIL.map((item) => (
            <Hint
              key={item.id}
              label={item.label}
              side="right"
              render={
                <button
                  type="button"
                  aria-label={item.label}
                  aria-pressed={page === item.id}
                  onClick={() => setPage(item.id)}
                  className={cn(
                    "grid size-8 place-items-center rounded-md text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4",
                    page === item.id
                      ? "bg-sidebar-accent text-sidebar-accent-foreground"
                      : "hover:bg-sidebar-accent/60 hover:text-foreground",
                  )}
                />
              }
            >
              {item.icon}
            </Hint>
          ))}
          <span className="flex-1" />
          <span className="grid size-6 place-items-center rounded-full bg-primary text-[10px] font-semibold text-primary-foreground">
            {initial}
          </span>
        </nav>
        <div className="flex min-w-0 flex-1">
          {page === "home" ? (
            <HomePage nickname={nickname} assistant={assistant} />
          ) : (
            <InterfacePage part={part} ui={fonts.ui?.name} code={fonts.code} />
          )}
        </div>
      </div>
    </figure>
  );
}

/** Home: the scene with the greeting and the message box, then cards to scroll down to. */
function HomePage({
  nickname,
  assistant,
}: {
  nickname: string | undefined;
  assistant: string;
}) {
  const home = useHome();
  return (
    <div className="min-w-0 flex-1 overflow-y-auto bg-background">
      <HomeTop
        scene={home.scene}
        clock={home.clock}
        text={greetingText(home, nickname, assistant)}
        assistant={assistant}
      />
      <div className="grid gap-3 p-4 @lg:grid-cols-2">
        <Card title="Working now">
          <Row>
            <StatusIcon status="working" />
            <span className="truncate">Fix the export button</span>
          </Row>
          <Row>
            <StatusIcon status="waiting" />
            <span className="truncate">Write release notes</span>
          </Row>
        </Card>
        <Card title="Projects">
          {["Workstation", "Website", "Notes"].map((name, index) => (
            <Row key={name}>
              <FolderIcon
                className={cn(
                  "size-3.5",
                  index === 0 ? "text-primary" : "text-muted-foreground",
                )}
              />
              <span className="truncate">{name}</span>
            </Row>
          ))}
        </Card>
        <Card title="Pull requests">
          <Row>
            <StatusIcon status="done" />
            <span className="truncate">Safari export fallback</span>
          </Row>
          <Row>
            <StatusIcon status="failed" />
            <span className="truncate">Faster settings</span>
          </Row>
        </Card>
        <Card title="Usage">
          <span className="text-lg font-semibold tabular-nums">7.7M</span>
          <span className="text-muted-foreground">tokens this week</span>
          <span className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
            <span className="block h-full w-2/3 rounded-full bg-primary" />
          </span>
        </Card>
        <Card title="Inbox">
          <Row>
            <StatusIcon status="new" />
            <span className="min-w-0 flex-1 truncate">Release notes ready</span>
            <span className="rounded-md bg-primary px-2 py-0.5 font-medium text-primary-foreground">
              Open
            </span>
          </Row>
          <Row>
            <span className="text-muted-foreground">9:00</span>
            <span className="truncate">
              Morning summary,{" "}
              <span className="text-primary underline underline-offset-2">
                scheduled
              </span>
            </span>
          </Row>
        </Card>
      </div>
    </div>
  );
}

/** Home's top: the scene, the day and time, the greeting and the message box, as Home shows them now. */
function HomeTop({
  scene,
  clock,
  text,
  assistant,
}: {
  scene: SceneId;
  clock: boolean;
  text: string | undefined;
  assistant: string;
}) {
  return (
    <section
      aria-label="Greeting preview"
      className="relative isolate flex aspect-[16/10] flex-col items-center justify-center gap-2 overflow-hidden px-6"
    >
      {scene === "none" ? null : (
        <div className="absolute inset-0 -z-10">
          <Scene scene={scene} />
        </div>
      )}
      {clock ? (
        <p className="text-[11px] text-white/85 drop-shadow-md @xl:text-xs">
          {dayAndTime(new Date())}
        </p>
      ) : null}
      {text === undefined ? null : (
        <p className="text-center text-lg font-semibold tracking-tight text-white drop-shadow-md @xl:text-2xl">
          {text}
        </p>
      )}
      <div className="mt-1 flex h-9 w-full max-w-xs items-center rounded-xl bg-background/85 px-3 text-xs text-muted-foreground shadow-sm ring-1 ring-foreground/10 backdrop-blur-md @xl:h-11 @xl:max-w-md @xl:text-sm">
        <span className="truncate">Describe a task, ask {assistant}…</span>
      </div>
    </section>
  );
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 rounded-xl bg-card p-3 text-xs">
      <span className="pb-1 font-medium">{title}</span>
      {children}
    </div>
  );
}

function Row({ children }: { children: ReactNode }) {
  return (
    <span className="flex min-w-0 items-center gap-2 py-0.5">{children}</span>
  );
}

// Every kind of token a theme colours: comments, keywords, types, strings and templates, numbers, booleans,
// regular expressions, functions, parameters, operators and JSX tags with their attributes. Kept light on purpose.
const SAMPLE = `// Workstation, est. 2026. Coffee sold separately.
type Mood = "shipping" | "debugging" | "napping";

interface Agent {
  name: string;
  coffee: number;
  confident?: boolean;
}

const EXCUSE = /works on my machine/i;
export const BUGS_LEFT = 99 - 98; // close enough

const athena: Agent = { name: "Athena", coffee: 3, confident: true };

export async function ship(agent: Agent, mood: Mood = "shipping") {
  if (agent.coffee <= 0) throw new Error("No coffee, no deploy");
  return \`\${agent.name} is \${mood}\`;
}

export const ShipIt = () => <button onClick={() => ship(athena)}>Ship it</button>;
`;

const DIFF = `@@ -1,2 +1,2 @@ export async function ship(agent) {
-  // It works on my machine.
+  // It works on every machine. Probably.
`;

// A shell session as the terminal prints it, ANSI colours and all, so the theme's terminal colours show too.
const ESC = "\u001b[";
const TERMINAL = [
  `${ESC}32m~/workstation${ESC}0m ${ESC}35m❯${ESC}0m workstation ship --friday`,
  `${ESC}32m✓${ESC}0m Tests passed ${ESC}2m(42 of 42, suspiciously)${ESC}0m`,
  `${ESC}32m✓${ESC}0m Lint has no notes`,
  `${ESC}33m!${ESC}0m It is Friday, 4:59 pm. Proceeding anyway`,
  `${ESC}31m✗${ESC}0m Coffee: ${ESC}1mempty${ESC}0m`,
  `${ESC}36mShipped in 1.2s.${ESC}0m Go home.`,
].join("\n");

/**
 * Interface: the fonts and how conversations read. A heading and a paragraph in the interface font, a short exchange
 * at the chat text size, code in the code font, and the message box with its hint and spell check. It scrolls to the
 * part the section in view changes: the type for fonts, the message box for behaviour.
 */
function InterfacePage({
  part,
  ui,
  code,
}: {
  part: PreviewPart;
  ui: string | undefined;
  code: FontChoice | undefined;
}) {
  const preferences = usePreferences();
  const sendWith = preferences.value("appearance.sendWith") ?? "enter";
  const spellCheck = preferences.value("appearance.spellCheck") === true;
  const hint = preferences.value("appearance.composerHint") !== false;
  const page = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = page.current;
    if (box === null) return;
    // Scrolls the preview only: scrollIntoView would move the settings page too.
    box.scrollTo({
      top: part === "reading" ? box.scrollHeight : 0,
      behavior: "smooth",
    });
  }, [part]);
  const userBubble =
    "ml-auto max-w-[85%] rounded-2xl bg-[color-mix(in_oklab,var(--primary)_18%,var(--background))] px-4 py-2.5";
  return (
    <div className="flex min-w-0 flex-1 flex-col bg-background">
      <div
        ref={page}
        className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-5 @xl:p-8"
      >
        <section className="flex flex-col gap-2">
          <Label>{ui ?? "Interface"}</Label>
          <span className="text-2xl font-semibold tracking-tight @xl:text-3xl">
            Release notes for 1.4
          </span>
          <p className="text-sm leading-relaxed text-muted-foreground @xl:text-base">
            Export now falls back to a download on Safari, settings open 40%
            faster, and names with 0, O, 1, l and I are easy to tell apart.
          </p>
          <span className="flex flex-wrap gap-x-4 gap-y-1 pt-1 text-sm">
            <span className="font-light">Light</span>
            <span>Regular</span>
            <span className="font-medium">Medium</span>
            <span className="font-semibold">Semibold</span>
            <span className="font-bold">Bold</span>
            <span className="text-muted-foreground tabular-nums">
              0123456789
            </span>
          </span>
        </section>
        <section className="flex flex-col gap-2">
          <Label>{code?.name ?? "Code"}</Label>
          {/* The code block conversations use, highlighted the same way, in the theme's colours. */}
          <MarkdownCode code={SAMPLE} lang="tsx" />
          <MarkdownCode code={DIFF} lang="diff" />
          <MarkdownCode code={TERMINAL} lang="ansi" />
        </section>
        <section className="flex flex-col gap-3 text-(length:--chat-text)">
          <Label>Conversation</Label>
          <span className={userBubble}>Why won’t Athena ship on Fridays?</span>
          <p className="leading-relaxed">
            She will, but{" "}
            <code
              className="rounded bg-muted px-1 text-[0.9em]"
              style={{ fontFamily: code?.family }}
            >
              ship()
            </code>{" "}
            throws once the coffee runs out. Refill it and try again.
          </p>
        </section>
      </div>
      <div className="flex shrink-0 flex-col gap-1.5 px-4 pb-4">
        <div className="flex items-end gap-2 rounded-xl bg-card px-3 py-2.5 text-(length:--chat-text) ring-2 ring-ring/50">
          <PlusIcon className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1">
            Fix the{" "}
            <span
              className={cn(
                spellCheck &&
                  "underline decoration-destructive decoration-wavy underline-offset-4",
              )}
            >
              faling
            </span>{" "}
            one
            <span className="ml-px inline-block h-3.5 w-px translate-y-0.5 bg-primary" />
          </span>
          <span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground">
            <ArrowUpIcon className="size-3.5" />
          </span>
        </div>
        {hint ? (
          <span className="px-1 text-[11px] text-muted-foreground">
            {sendWith === "mod-enter" ? "Ctrl+Enter" : "Enter"} to send · /
            commands · # agents · $ skills · @ files
          </span>
        ) : null}
      </div>
    </div>
  );
}

function Label({ children }: { children: ReactNode }) {
  return (
    <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-wide">
      {children}
    </span>
  );
}
