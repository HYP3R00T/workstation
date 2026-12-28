// The `widgets` tool: an agent makes a widget, keeps its data up to date, puts it on Home or a project's page, shows it
// in the chat and looks at it. What it may run stays the person's to allow. The design is docs/designs/widgets.md.
import {
  OWN_WIDGET,
  type Placed,
  WIDGETS_TOOL,
  type WidgetInfo,
  WidgetSize,
  widgetId,
} from "@workstation/protocol";
import type { WidgetHost } from "../../../apps/widgets/host.ts";
import {
  answeringTo,
  parseWidget,
} from "../../../base/shared/widget-source.ts";
import {
  defineExtension,
  defineTool,
  type ToolExecutionResult,
} from "../../../models/engine/durable.ts";
import { int, obj, oneOf, opt, str } from "../../../models/engine/schema.ts";
import type { ToolGroupEntry } from "../../tools/catalog.ts";
import { refusal, takeALook } from "../studios/look.ts";
import { studioTools } from "../studios/tool.ts";

/** What Core lends the tool. Set while Core runs. */
export const widgetTools: { host: WidgetHost | undefined } = {
  host: undefined,
};

const text = (value: string): ToolExecutionResult<never> => ({
  output: [{ type: "text" as const, text: value }],
});

const PAGE_HELP = `source is an Astro component. Between its two --- lines stand first what it is, each a plain value on one line: export const title = "Rain"; export const icon = "cloud-rain"; (a Lucide icon) export const size = [4, 3]; (3 to 12 twelfths of the page wide, and at most 1 to 12 rows of 84 pixels high: the card is as high as what it shows, so give the rows a full one needs, and use no height of 100% or 100vh), and if a shell command makes its data, export const refresh = "…"; whose output, JSON or text, is the data and which waits for the person's yes, and export const every = 10; for the minutes between two runs. Then comes its code, and under the second --- its markup with {values}, <style> and, only for what a press changes in place, <script>. It runs in its card and not on a server, with no network and no imports, and is drawn again whole when what it shows changes. widget.data is its data, undefined while there is none. const value = await widget.read(path) reads what Workstation knows: /api/workspace (projects, sections, conversations, inbox, questions), /api/activity?count=, /api/schedules, /api/agenda?days= (what comes up: runs and dates), /api/studios, /api/usage/days?count=, /api/usage/subscriptions, /api/machine, /api/git/activity?days=, /api/github/pulls, /api/github/issues, /api/projects/<id>/github; widget.project is the project whose page it is on. On a press, data-open="#/c/<conversation>", or a link from its data, goes there, and data-answer={JSON.stringify(value)} sends the value to this conversation; a script does the same with widget.open(address) and widget.answer(value). widget.ago(ms); widget.idle(true) takes it off the page while it has nothing to say. await widget.icon(name) is an icon as markup, for set:html, by its Lucide name or as a project or studio has it. The theme's colors are CSS variables such as --primary, --muted-foreground, --border, --success and --chart-1, and a project's color is var(--project-<color>); plain text, tables, buttons and inputs are styled; also class big, muted, row, primary. A list row: <button class="item" data-open="…"><i class="dot" style="background: var(--success)" /><span><b>text</b><em>more</em></span><small>note</small></button>.`;

/** A name for its file from its title, one that is free. */
function nameFor(title: string, taken: (name: string) => boolean): string {
  const name =
    title
      .toLowerCase()
      .normalize("NFKD")
      .replaceAll(/[^a-z0-9]+/g, "-")
      .replaceAll(/^-+|-+$/g, "")
      .slice(0, 50) || "widget";
  for (let at = 1; ; at += 1) {
    const free = at === 1 ? name : `${name}-${at}`;
    if (!taken(free)) return free;
  }
}

/** Every page widgets sit on, by what the agent calls it. */
function pageOf(
  host: WidgetHost,
  on: string,
): { surface: string; name: string } {
  if (on.toLowerCase() === "home") return { surface: "home", name: "Home" };
  const project = host
    .projects()
    .find(
      ({ id, name }) => id === on || name.toLowerCase() === on.toLowerCase(),
    );
  if (project === undefined)
    throw new Error(`There is no project "${on}". Give "home" or a project.`);
  return { surface: `project:${project.id}`, name: project.name };
}

const pages = (host: WidgetHost) => [
  { surface: "home", name: "Home" },
  ...host
    .projects()
    .map(({ id, name }) => ({ surface: `project:${id}`, name })),
];

function show(host: WidgetHost, info: WidgetInfo): string {
  const where = pages(host)
    .filter(({ surface }) =>
      host.layout(surface).some(({ widget }) => widget === info.id),
    )
    .map(({ name }) => name);
  const own = host.own.list.find(({ id }) => id === info.id);
  return [
    `${info.id}  "${info.title}"  ${info.size.join("×")}  ${where.length === 0 ? "on no page" : `on ${where.join(", ")}`}${info.studio === undefined ? "" : `  from ${info.studio}`}`,
    ...(own?.refresh === undefined
      ? []
      : [
          `  Runs every ${own.refresh.minutes} min: ${own.refresh.command}${own.refresh.state === "on" ? "" : "  (waits for the person to press Allow in the widget)"}`,
        ]),
    ...(own?.shipped?.changed !== true
      ? []
      : [
          `  Changed from Workstation's own${own.shipped.newer ? ', which has a newer one since: "original" brings it' : ""}.`,
        ]),
    ...(own?.problem === undefined
      ? []
      : [`  Problem: ${own.problem} Its file: ${own.path}`]),
  ].join("\n");
}

const widgetsTool = defineTool({
  name: WIDGETS_TOOL,
  deferred: true,
  description: `Widgets are cards on Home and on projects' pages. Use this when the person wants to see something there, such as the weather, a count or a list, or asks to change those pages. "list": all of them and where they are. "create": a new one on a page; give its source, and its data. ${PAGE_HELP} Workstation's own, such as Git activity, are files here too and changed the same way: "source" gives a widget's source, "update" takes the whole of it changed, or edit its file. "original": put one of Workstation's back as it came. Data alone changes what it shows without touching its page. "place": put any widget on a page, move or resize it there. "remove": take it off a page. "delete": delete one. "show": draw it in this chat. "look": a picture of it on its page; do this after create and after changing its source.`,
  parameters: obj({
    action: oneOf([
      "list",
      "create",
      "source",
      "update",
      "original",
      "place",
      "remove",
      "delete",
      "show",
      "look",
    ]),
    widget: opt(str({ description: "All but list and create: its id." })),
    on: opt(
      str({
        description:
          'create, place, remove, look: "home" (the default) or a project\'s name. create: "nowhere" to only show it in the chat.',
      }),
    ),
    before: opt(
      str({
        description: "create, place: the id of the widget it goes before.",
      }),
    ),
    width: opt(int({ description: "place: 3 to 12 twelfths of the page." })),
    height: opt(
      int({
        description:
          "place: 1 to 12 rows of 84 pixels, which it then keeps. Only when the person wants a certain height: without it, it is as high as what it shows.",
      }),
    ),
    source: opt(str({ description: "create, update: the .astro file." })),
    data: opt(str({ description: "create, update: as JSON." })),
  }),
  replay: "unsafe",
  execute: async (args, api, context) => {
    const { host } = widgetTools;
    if (host === undefined) return refusal("Widgets are not running.");
    try {
      const { action, on = "home", before } = args;
      if (action === "list")
        return text(
          host
            .all()
            .map((info) => show(host, info))
            .join("\n"),
        );

      const data =
        args.data === undefined
          ? undefined
          : (JSON.parse(args.data) as unknown);
      if (action === "create") {
        const page = on === "nowhere" ? undefined : pageOf(host, on);
        const { source = "" } = args;
        const file = parseWidget(source);
        if ("problem" in file) return refusal(file.problem);
        const name = nameFor(file.title, (taken) => host.own.has(taken));
        const made = await host.own.write(
          name,
          answeringTo(source, Number(api.conversationId)),
        );
        if (data !== undefined) await host.own.setData(name, data);
        if (page !== undefined) await put(host, page.surface, made, before);
        return text(`Made.\n${show(host, made)}`);
      }

      const id = widgetId(args.widget?.trim() ?? "");
      if (action === "original") {
        const made = await host.own.original(id.replace(OWN_WIDGET, ""));
        return text(`Put back as it came.\n${show(host, made)}`);
      }
      const info = host
        .all()
        .find((item) => item.id === id || item.id === `${OWN_WIDGET}${id}`);
      if (info === undefined)
        return refusal(`There is no widget "${id}". See the list.`);
      const name = info.id.slice(OWN_WIDGET.length);
      const own = host.own.list.find((item) => item.id === info.id);
      if (own === undefined && ["source", "update", "delete"].includes(action))
        return refusal(
          `${info.title} is part of the studio ${info.studio}: change it in the studio's web part. It can be placed and removed here.`,
        );
      switch (action) {
        case "source":
          return text(host.own.get(name).file.source);
        case "update": {
          if (args.source !== undefined)
            await host.own.write(
              name,
              answeringTo(args.source, own?.conversation),
            );
          if (data !== undefined) await host.own.setData(name, data);
          return text(`Updated.\n${show(host, host.own.get(name).info)}`);
        }
        case "delete":
          await host.own.remove(name);
          return text("Deleted.");
        case "place": {
          const page = pageOf(host, on);
          const now = host
            .layout(page.surface)
            .find(({ widget }) => widget === info.id);
          await put(
            host,
            page.surface,
            {
              id: info.id,
              size: sizeOf(args, now?.size ?? info.size),
              fixed: args.height !== undefined || now?.fixed === true,
            },
            before,
          );
          return text(
            `${page.name} now holds, in order: ${order(host, page.surface)}`,
          );
        }
        case "remove": {
          const page = pageOf(host, on);
          await host.arrange(
            page.surface,
            host
              .layout(page.surface)
              .filter(({ widget }) => widget !== info.id),
          );
          return text(
            `${page.name} now holds, in order: ${order(host, page.surface)}`,
          );
        }
        case "show":
          // The chat draws it from this call.
          return text("Shown.");
        case "look":
          return await takeALook(
            studioTools.visit,
            () => {
              const page =
                args.on === undefined
                  ? pages(host).find(({ surface }) =>
                      host
                        .layout(surface)
                        .some(({ widget }) => widget === info.id),
                    )
                  : pageOf(host, on);
              return page === undefined
                ? { why: "It is on no page. Place it first." }
                : {
                    address:
                      page.surface === "home"
                        ? "#/home"
                        : `#/projects/${page.surface.slice("project:".length)}/overview`,
                    target: `document.querySelector('[data-widget="${info.id}"]')`,
                    missing: `It does not show on ${page.name}.`,
                    close: true,
                  };
            },
            context.abortSignal,
          );
      }
    } catch (error) {
      return refusal(error instanceof Error ? error.message : String(error));
    }
  },
});

function sizeOf(
  {
    width,
    height,
  }: { width?: number | undefined; height?: number | undefined },
  now: WidgetSize,
): WidgetSize {
  const size = WidgetSize.safeParse([width ?? now[0], height ?? now[1]]);
  if (!size.success)
    throw new Error("A width is 3 to 12, and a height 1 to 12.");
  return size.data;
}

const order = (host: WidgetHost, surface: string) =>
  host
    .layout(surface)
    .map(({ widget }) => widget)
    .join(", ") || "nothing";

/** Puts a widget on a page before another one, or where it is, or at the end. */
async function put(
  host: WidgetHost,
  surface: string,
  { id, size, fixed }: Pick<WidgetInfo, "id" | "size"> & { fixed?: boolean },
  before: string | undefined,
): Promise<void> {
  const layout = [...host.layout(surface)];
  const placed: Placed = {
    widget: id,
    size,
    ...(fixed === true ? { fixed } : {}),
  };
  const at = layout.findIndex(({ widget }) => widget === id);
  if (before === undefined && at >= 0) layout[at] = placed;
  else {
    if (at >= 0) layout.splice(at, 1);
    const to = layout.findIndex(({ widget }) => widget === before);
    if (before !== undefined && to < 0)
      throw new Error(`"${before}" is not on that page.`);
    layout.splice(to < 0 ? layout.length : to, 0, placed);
  }
  await host.arrange(surface, layout);
}

/** On by default: "show me X on Home" is a wish anyone may have. */
export function widgetsGroup(): ToolGroupEntry {
  return {
    id: "widgets",
    name: "Widgets",
    description:
      "Make widgets, keep them up to date, and put them on Home, a project's page or in the chat.",
    kind: "builtin",
    needsFolder: false,
    tools: [
      {
        name: WIDGETS_TOOL,
        label: "Widgets",
        description:
          "Make, change, place and look at the widgets on Home and projects' pages.",
        enabledByDefault: true,
        card: {
          use: "Something the person wants to see at a glance, again and again.",
          avoid:
            "Something to see once: an answer or show_card does. A place to work: a studio.",
          with: ["build-studio", "studios"],
        },
      },
    ],
    extension: defineExtension({
      name: "workstation-widgets",
      tools: [widgetsTool],
    }),
    registrations: [widgetsTool],
  };
}
