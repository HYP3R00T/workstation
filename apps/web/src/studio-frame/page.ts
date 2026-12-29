// A web page put up in a studio's frame as it was made (Core packs it: apps/core/src/apps/studios/build/page.ts). It has the frame
// to itself, without the app's styles, and what it fetches from its own server is asked of the studio's routes.
import type { StudioWebContext } from "@workstation/studio-api";
import { createElement, useEffect } from "react";
import type { App } from "./context.ts";

type Script = { code: string } | { load: () => Promise<unknown> };
type Page = { html: string; css: string; scripts: Script[] };

/** An answer of the studio's Core part, as the route gave it. */
type Said = { status: number; body: unknown };

function addCss(text: string): void {
  const style = document.createElement("style");
  style.textContent = text;
  document.head.append(style);
}

async function bodyOf(request: Request): Promise<unknown> {
  if (request.method === "GET" || request.method === "HEAD") return undefined;
  const type = request.headers.get("content-type") ?? "";
  if (/form/.test(type)) {
    const form = await request.formData();
    const files = [...form.values()].some((value) => typeof value !== "string");
    if (files)
      throw new TypeError(
        "A studio's screen cannot upload files: send a path.",
      );
    return Object.fromEntries(form);
  }
  const text = await request.text();
  if (text === "") return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** `fetch` for the page: its own addresses are the studio's routes, and there are no others. */
function fetchFor(app: App): typeof fetch {
  return async (input, init) => {
    const named = input instanceof Request ? input.url : String(input);
    const url = new URL(named, `${location.origin}/`);
    if (url.origin !== location.origin)
      throw new TypeError(
        `A studio's screen has no network: ask ${url.origin} from the Core part, in a route.`,
      );
    const request =
      input instanceof Request
        ? new Request(input, init)
        : new Request(url, init);
    const body = await bodyOf(request);
    const { status, body: said } = await app.ask<"fetch", Said>("fetch", {
      method: request.method === "HEAD" ? "GET" : request.method,
      path: url.pathname + url.search,
      ...(body === undefined ? {} : { body }),
    });
    if (status === 204 || status === 304) return new Response(null, { status });
    return typeof said === "string"
      ? new Response(said, { status })
      : Response.json(said, { status });
  };
}

async function runCode(code: string): Promise<void> {
  const url = URL.createObjectURL(
    new Blob([code], { type: "text/javascript" }),
  );
  await new Promise<void>((done) => {
    const script = document.createElement("script");
    script.src = url;
    // A script that fails says so itself; those after it still run, as in any page.
    script.onload = script.onerror = () => done();
    document.body.append(script);
  });
  URL.revokeObjectURL(url);
}

let up = false;

async function show(page: Page): Promise<void> {
  if (up) return;
  up = true;
  const root = document.documentElement;
  const made = new DOMParser().parseFromString(page.html, "text/html");
  for (const sheet of document.styleSheets) sheet.disabled = true;
  for (const { name, value } of [...made.documentElement.attributes])
    root.setAttribute(name, value);
  for (const { name, value } of [...made.body.attributes])
    document.body.setAttribute(name, value);
  addCss(page.css);
  document.body.prepend(...made.body.childNodes);
  for (const script of page.scripts)
    if ("code" in script) await runCode(script.code);
  for (const script of page.scripts) if ("load" in script) await script.load();
  // They came and went before the page was here.
  document.dispatchEvent(new Event("DOMContentLoaded", { bubbles: true }));
  window.dispatchEvent(new Event("load"));
}

/** What a packed page calls, by the name the packer gives it. */
export const pageTools = (app: App) => ({
  addCss,
  putUp: (ctx: StudioWebContext, page: Page) => {
    // Without the other way to ask, packages such as axios use fetch.
    Object.assign(window, {
      fetch: fetchFor(app),
      XMLHttpRequest: undefined,
      workstation: ctx,
    });
    const title = /<title[^>]*>([^<]*)<\/title/i.exec(page.html)?.[1]?.trim();
    ctx.screens.add({
      id: "main",
      title: title || ctx.id,
      component: () => {
        useEffect(() => {
          void app.during(show(page)).catch((error: unknown) => {
            window.reportError(error);
          });
        }, []);
        return createElement("span", { hidden: true });
      },
    });
  },
});
