// The program that turns widgets' files into what their pages run (compiled.ts): Astro's own compiler, and its small
// runtime packed with each. It runs nothing of theirs. Astro as a whole is not here, nor needed: no server, no routes.
import { text } from "node:stream/consumers";
import { fileURLToPath } from "node:url";
import { transform } from "@astrojs/compiler-rs";
import { build, type Plugin } from "rolldown";
import type { Answer } from "../../base/shared/ask-program.ts";
import { messageOf } from "../../base/shared/errors.ts";
import type { Compiled } from "./compiled.ts";

const RUNTIME: Readonly<Record<string, string>> = {
  "@astrojs/runtime": fileURLToPath(import.meta.resolve("@astrojs/runtime")),
  "@astrojs/runtime/compiler-runtime": fileURLToPath(
    import.meta.resolve("@astrojs/runtime/compiler-runtime"),
  ),
};
const WIDGET = "\0widget";
const ENTRY = "\0entry";

/** What the page does with the component: page.ts has `startWidget`. */
const entry = (scripts: readonly string[]) => `
import Widget from ${JSON.stringify(WIDGET)};
import { createRenderer } from "@astrojs/runtime";
const renderer = createRenderer({
  componentAssets: async () => ({ styles: [], resolve: {}, componentMetadata: [] }),
  resolve: async (path) => path,
});
startWidget(() => renderer.renderToString(Widget, { partial: true }), [
${scripts.map((code) => `async () => {\n${code}\n}`).join(",\n")}
]);`;

async function compile(source: string): Promise<Compiled> {
  const out = transform(source, {
    filename: "/widget.astro",
    internalURL: "@astrojs/runtime/compiler-runtime",
    resolvePath: (path) => path,
  });
  const wrong = out.diagnostics.find(({ severity }) => severity === "error");
  if (wrong !== undefined) {
    const line = wrong.labels[0]?.line;
    throw new Error(
      `${line === undefined ? "" : `Line ${line}: `}${wrong.text}${wrong.hint ? ` ${wrong.hint}` : ""}`,
    );
  }
  if (/<script\b/i.test(out.code))
    throw new Error(
      "A widget's <script> has no attributes: no is:inline, define:vars, type or src.",
    );
  const scripts = out.scripts.map((script) => {
    if (script.type !== "inline")
      throw new Error("A widget's <script> holds its code and has no src.");
    const { code = "" } = script;
    if (/^\s*import\b[^(]/m.test(code))
      throw new Error("A widget's <script> imports nothing.");
    return code;
  });
  const parts: Plugin = {
    name: "widget",
    resolveId(id, from) {
      if (id === ENTRY || id === WIDGET) return id;
      if (id in RUNTIME) return RUNTIME[id];
      // The component's styles, which are in `out.css`.
      if (id.includes("?astro&")) return "\0none";
      if (from === WIDGET || from === ENTRY)
        throw new Error(`A widget imports nothing, and this one has "${id}".`);
      return null;
    },
    load(id) {
      if (id === ENTRY) return { code: entry(scripts), moduleType: "ts" };
      if (id === WIDGET) return { code: out.code, moduleType: "ts" };
      if (id === "\0none") return { code: "", moduleType: "js" };
      return null;
    },
  };
  const packed = await build({
    input: ENTRY,
    platform: "browser",
    write: false,
    logLevel: "silent",
    plugins: [parts],
    output: { format: "iife", minify: true, codeSplitting: false },
  });
  const [chunk] = packed.output;
  return {
    code: chunk?.type === "chunk" ? chunk.code : "",
    css: out.css.join("\n"),
  };
}

const sources = JSON.parse(await text(process.stdin)) as string[];
const made = await Promise.all(
  sources.map((source) =>
    compile(source).then(
      (made): Answer<Compiled> => ({ made }),
      (error: unknown): Answer<Compiled> => ({ error: messageOf(error) }),
    ),
  ),
);
process.stdout.write(JSON.stringify({ made }), () => process.exit(0));
