// What a browser gives every page and an app has to bring itself: zoom, full screen, reload, finding text, and the menu
// of the right mouse button. All other keys, Ctrl+T, Ctrl+N, Ctrl+W and Ctrl+Tab among them, go to the page and its commands.
import {
  app,
  type BaseWindow,
  clipboard,
  Menu,
  type MenuItemConstructorOptions,
  type WebContents,
} from "electron";
import { openOutside } from "./guard.ts";
import { isOutside } from "./reach.ts";
import { spellingItems } from "./spelling.ts";

type Key = { key: string; control: boolean; alt: boolean; shift: boolean };
export type Deed = "in" | "out" | "usual" | "full" | "reload" | "quit" | "find";

export function deedOf({ key, control, alt, shift }: Key): Deed | undefined {
  if (alt) return undefined;
  if (!control) return { F11: "full", F5: "reload" }[key] as Deed | undefined;
  if (key === "+" || key === "=") return "in";
  if (shift) return undefined;
  return { "-": "out", "0": "usual", r: "reload", q: "quit", f: "find" }[key] as
    | Deed
    | undefined;
}

export function bringKeys(
  window: BaseWindow,
  page: WebContents,
  /** Whether links to elsewhere may be opened: not in a preview. */
  hasLinks: boolean,
  /** How far down the window the page begins. */
  top: number,
  on: { find: () => void; reload: () => void },
): void {
  page.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown") return;
    const deed = deedOf(input);
    if (deed === undefined) return;
    event.preventDefault();
    if (deed === "in")
      page.setZoomLevel(Math.min(page.getZoomLevel() + 0.5, 5));
    else if (deed === "out")
      page.setZoomLevel(Math.max(page.getZoomLevel() - 0.5, -4));
    else if (deed === "usual") page.setZoomLevel(0);
    else if (deed === "full") window.setFullScreen(!window.isFullScreen());
    else if (deed === "reload") on.reload();
    else if (deed === "find") on.find();
    else app.quit();
  });
  // Not there when the page shows a menu of its own.
  page.on("context-menu", (_event, at) => {
    const items: MenuItemConstructorOptions[] = spellingItems(page, at);
    if (hasLinks && isOutside(at.linkURL))
      items.push(
        { label: "Open link", click: () => openOutside(at.linkURL) },
        { label: "Copy link", click: () => clipboard.writeText(at.linkURL) },
      );
    if (at.mediaType === "image" && at.hasImageContents)
      items.push({
        label: "Copy image",
        click: () => page.copyImageAt(at.x, at.y),
      });
    if (at.isEditable)
      items.push(
        { role: "cut", enabled: at.editFlags.canCut },
        { role: "copy", enabled: at.editFlags.canCopy },
        { role: "paste", enabled: at.editFlags.canPaste },
        { role: "selectAll" },
      );
    else if (at.selectionText.trim() !== "") items.push({ role: "copy" });
    if (items.length === 0) return;
    // At the mouse, or at the text when the keyboard asked for it.
    const place =
      at.menuSourceType === "keyboard"
        ? { x: Math.round(at.x), y: Math.round(at.y + top) }
        : {};
    Menu.buildFromTemplate(items).popup({ window, ...place });
  });
}
