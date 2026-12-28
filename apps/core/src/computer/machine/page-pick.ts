// What the person points at on a page: what it is, where it stands, and which file of the project it comes from, when
// the page is served by a dev server that says so.
import { SourceMap, type SourceMapPayload } from "node:module";
import type { PageBox, PagePoint } from "@workstation/protocol";
import type { Page } from "./chromium.ts";

type Described = { label: string; box: PageBox; path: string; lines: string[] };

/** What the page's framework knows of an element, read in the page's own world. */
type Origin = {
  names?: string[];
  file?: string;
  line?: number;
  /** React 19 keeps the stack of the call that made it. */
  stack?: string;
};

const ORIGIN = `function () {
  const names = [];
  let origin = {};
  const svelte = this.__svelte_meta?.loc;
  if (svelte) return { file: String(svelte.file), line: Number(svelte.line) };
  for (let vue = this.__vueParentComponent; vue && names.length < 4; vue = vue.parent) {
    names.push(String(vue.type?.name ?? vue.type?.__name ?? ""));
    origin.file ??= vue.type?.__file && String(vue.type.__file);
  }
  const key = Object.keys(this).find((name) => name.startsWith("__reactFiber$"));
  const fiber = key && this[key];
  if (fiber) {
    if (fiber._debugSource) origin = { file: String(fiber._debugSource.fileName), line: Number(fiber._debugSource.lineNumber) };
    else if (fiber._debugStack) origin.stack = String(fiber._debugStack.stack ?? fiber._debugStack);
    for (let up = fiber.return; up && names.length < 4; up = up.return) {
      const name = typeof up.type === "function" ? up.type.displayName ?? up.type.name : up.type?.displayName ?? up.type?.render?.name;
      if (typeof name === "string" && name !== "") names.push(name);
    }
  }
  return { ...origin, names: names.filter(Boolean) };
}`;

/** The place in the code that a line of a stack names, through the source map the dev server put in the script. */
async function fromStack(
  page: Page,
  stack: string,
): Promise<{ file: string; line: number } | undefined> {
  for (const [, url = "", line, column] of stack.matchAll(
    /(https?:\/\/[^\s()]+?):(\d+):(\d+)/g,
  )) {
    // The framework's own part of the stack.
    if (/node_modules|\/@|\.vite\//.test(url)) continue;
    const file = decodeURIComponent(URL.parse(url)?.pathname ?? url);
    const text = await page.loaded(url);
    const map =
      /\/\/# sourceMappingURL=data:application\/json[^,]*;base64,([\w+/=]+)\s*$/.exec(
        text ?? "",
      )?.[1];
    if (map !== undefined)
      try {
        const found = new SourceMap(
          JSON.parse(
            Buffer.from(map, "base64").toString("utf8"),
          ) as SourceMapPayload,
        ).findEntry(Number(line) - 1, Number(column) - 1);
        if ("originalLine" in found)
          return { file, line: found.originalLine + 1 };
      } catch {}
    // Without a map the line is of what the server made of it.
    return {
      file,
      line: map === undefined && /\.jsx?$/.test(file) ? Number(line) : 0,
    };
  }
  return undefined;
}

async function originOf(page: Page, element: string): Promise<string[]> {
  const origin = await page
    .withElement<Origin>(element, ORIGIN)
    .catch(() => undefined);
  if (typeof origin !== "object" || origin === null) return [];
  const at =
    origin.stack === undefined
      ? origin.file === undefined
        ? undefined
        : { file: origin.file, line: origin.line ?? 0 }
      : await fromStack(page, origin.stack.slice(0, 10_000)).catch(
          () => undefined,
        );
  const names = (origin.names ?? []).map((name) => name.slice(0, 80));
  return [
    ...(names.length === 0 ? [] : [`Component: ${names.join(", in ")}`]),
    ...(at === undefined
      ? []
      : [
          `Source: ${at.file.slice(0, 300)}${at.line > 0 ? `:${at.line}` : ""}`,
        ]),
  ];
}

export type Pointed = {
  label: string;
  box: PageBox;
  /** Finds it again. */
  path: string | undefined;
  lines: string[];
};

/** What is at the point, or in the area; undefined when there is nothing. In full only when it is picked. */
export async function pointedAt(
  page: Page,
  { x, y, width = 0, height = 0, keep = false }: PagePoint,
): Promise<Pointed | undefined> {
  if (width > 4 && height > 4) {
    const box = { x, y, width, height };
    if (!keep) return { label: "", box, path: undefined, lines: [] };
    const all = await page.apart<Described[]>(
      `workstationPage.inArea(${JSON.stringify(box)}).map(workstationPage.describe)`,
    );
    return {
      label: `area ${Math.round(width)}×${Math.round(height)}`,
      box,
      path: undefined,
      lines: [
        `An area ${Math.round(width)}×${Math.round(height)} at ${Math.round(x)},${Math.round(y)}, with:`,
        ...(all.length === 0
          ? ["nothing whole"]
          : all.map(({ label, path }) => `- ${label}, ${path}`)),
      ],
    };
  }
  const element = `workstationPage.at(${x}, ${y})`;
  if (!keep) {
    const seen = await page.apart<{ label: string; box: PageBox } | undefined>(
      `(() => { const item = ${element}; return item && { label: workstationPage.called(item), box: workstationPage.boxOf(item) }; })()`,
    );
    return seen && { ...seen, path: undefined, lines: [] };
  }
  const found = await page.apart<Described | undefined>(
    `(() => { const item = ${element}; return item && workstationPage.describe(item); })()`,
  );
  if (found === undefined) return undefined;
  return {
    ...found,
    lines: [...found.lines, ...(await originOf(page, element))],
  };
}

/** Room around it in its picture, so that it is seen where it stands. */
const AROUND = 48;

/** A picture of a box of the page with what is around it. */
export async function pictureOf(page: Page, box: PageBox): Promise<string> {
  const { width, height, left, top } = await page.apart<
    Record<"width" | "height" | "left" | "top", number>
  >(
    "({ width: innerWidth, height: innerHeight, left: scrollX, top: scrollY })",
  );
  const x = Math.max(0, box.x - AROUND);
  const y = Math.max(0, box.y - AROUND);
  return page.picture({
    x: x + left,
    y: y + top,
    width: Math.max(1, Math.min(width, box.x + box.width + AROUND) - x),
    height: Math.max(1, Math.min(height, box.y + box.height + AROUND) - y),
    scale: 1,
  });
}
