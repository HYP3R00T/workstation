// Icons for the pages of widgets, which import nothing: drawn here once each, and given to them as markup.
import type { ProjectIcon as IconId } from "@workstation/protocol";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { ICONS, ProjectIcon } from "@/components/ProjectIcon.tsx";

const drawn = new Map<string, Promise<string>>();

const componentName = (name: string): string =>
  name
    .split("-")
    .map((part) => part.slice(0, 1).toUpperCase() + part.slice(1))
    .join("");

async function draw(name: string): Promise<string> {
  const place = document.createElement("div");
  const root = createRoot(place);
  const own = name in ICONS || name.startsWith("emoji:");
  // The whole set is a file of its own, fetched when a widget wants more than a project's icons.
  const all = own ? undefined : (await import("lucide-react")).icons;
  const Icon =
    all?.[componentName(name) as keyof typeof all] ?? all?.Square ?? undefined;
  flushSync(() =>
    root.render(
      Icon === undefined ? (
        <ProjectIcon icon={name as IconId} color="default" />
      ) : (
        <Icon aria-hidden />
      ),
    ),
  );
  const markup = place.innerHTML;
  root.unmount();
  return `<span class="icon">${markup}</span>`;
}

/** An icon by its Lucide name, or as a project has it: one of its names, or `emoji:🚀`. */
export function iconMarkup(name: string): Promise<string> {
  const markup = drawn.get(name) ?? draw(name);
  drawn.set(name, markup);
  return markup;
}
