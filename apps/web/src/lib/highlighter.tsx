import type * as React from "react";
import {
  createCssVariablesTheme,
  createHighlighterCore,
  type GrammarState,
  type HighlighterCore,
} from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";

// Add the languages you need. Each one loads the first time it is used.
const languages = {
  bash: () => import("shiki/langs/shellscript.mjs"),
  css: () => import("shiki/langs/css.mjs"),
  diff: () => import("shiki/langs/diff.mjs"),
  html: () => import("shiki/langs/html.mjs"),
  javascript: () => import("shiki/langs/javascript.mjs"),
  json: () => import("shiki/langs/json.mjs"),
  jsx: () => import("shiki/langs/jsx.mjs"),
  markdown: () => import("shiki/langs/markdown.mjs"),
  python: () => import("shiki/langs/python.mjs"),
  sql: () => import("shiki/langs/sql.mjs"),
  tsx: () => import("shiki/langs/tsx.mjs"),
  typescript: () => import("shiki/langs/typescript.mjs"),
  yaml: () => import("shiki/langs/yaml.mjs"),
};

const aliases: Record<string, keyof typeof languages> = {
  js: "javascript",
  md: "markdown",
  py: "python",
  sh: "bash",
  shell: "bash",
  shellscript: "bash",
  ts: "typescript",
  yml: "yaml",
  zsh: "bash",
};

// Code takes its colours from the theme on screen: each kind of token is a CSS variable (--code-token-keyword and the
// rest, set in index.css from the theme's accent and status colours), so code changes with the theme and accent.
const THEME = createCssVariablesTheme({
  name: "workstation",
  variablePrefix: "--code-",
  fontStyle: true,
});

let highlighter: Promise<HighlighterCore> | undefined;

function getHighlighter() {
  highlighter ??= createHighlighterCore({
    themes: [THEME],
    langs: [],
    engine: createJavaScriptRegexEngine({ forgiving: true }),
  });

  return highlighter;
}

function getLanguage(language: string) {
  const name = language.toLowerCase();

  if (name === "ansi") {
    return name;
  }

  if (name in languages) {
    return name as keyof typeof languages;
  }

  return aliases[name] ?? null;
}

type Highlighter = ReturnType<typeof highlighterOf>;

const loaded = new Map<string, Highlighter>();

/** The highlighter of a language that was loaded before, so that its code is coloured in its first draw. */
export function loadedHighlighter(language: string): Highlighter | undefined {
  return loaded.get(getLanguage(language) ?? "");
}

const prepared = new Set<string>();

/**
 * Loads the languages of the code in these answers and uses each once, while the page has nothing else to do: a
 * language's first use takes up to a tenth of a second, which the page would stand still when the answers show.
 */
export function prepareCode(answers: readonly string[]): void {
  for (const answer of answers)
    for (const [, name = "", code = ""] of answer.matchAll(
      /^```([\w+-]+)\n([\s\S]*?)^```/gm,
    )) {
      const lang = getLanguage(name);
      if (lang === null || prepared.has(lang)) continue;
      prepared.add(lang);
      void loadHighlighter(lang).then(
        (ready) => {
          requestIdleCallback(() => void ready?.highlight(code), {
            timeout: 1000,
          });
        },
        () => prepared.delete(lang),
      );
    }
}

// Loads a language and returns a highlighter for it, or null for a language
// that is not listed.
export async function loadHighlighter(language: string) {
  const lang = getLanguage(language);

  if (!lang) {
    return null;
  }

  const shiki = await getHighlighter();

  if (lang !== "ansi" && !shiki.getLoadedLanguages().includes(lang)) {
    await shiki.loadLanguage(languages[lang]);
  }

  const ready = loaded.get(lang) ?? highlighterOf(shiki, lang);
  loaded.set(lang, ready);
  return ready;
}

function highlighterOf(
  shiki: HighlighterCore,
  lang: keyof typeof languages | "ansi",
) {
  return {
    // Returns one React node per line, and the grammar state after the last
    // line. Pass that state back to continue where the code left off.
    highlight(code: string, state?: GrammarState) {
      const tokenize = (text: string) =>
        shiki.codeToTokens(text, {
          lang,
          theme: "workstation",
          grammarState: state,
        }).tokens;

      // ANSI has no grammar state, so each line is tokenized on its own and
      // gets the same colors whether it arrives in one piece or streams.
      const tokens =
        lang === "ansi"
          ? code.split("\n").flatMap((line) => tokenize(line))
          : tokenize(code);

      return {
        lines: tokens.map((line) =>
          line.map((token, index) => (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: a token is its position in the line
              key={index}
              style={tokenStyle(token.color, token.fontStyle)}
            >
              {token.content}
            </span>
          )),
        ),
        state: shiki.getLastGrammarState(tokens),
      };
    },
  };
}

/** A token's colour and, from shiki's font style bits, italic, bold or underlined. */
function tokenStyle(
  color: string | undefined,
  fontStyle: number | undefined,
): React.CSSProperties {
  const style = fontStyle ?? 0;
  return {
    color,
    ...(style & 1 ? { fontStyle: "italic" } : {}),
    ...(style & 2 ? { fontWeight: 600 } : {}),
    ...(style & 4 ? { textDecoration: "underline" } : {}),
  };
}
