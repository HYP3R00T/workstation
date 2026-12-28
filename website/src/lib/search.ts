// The search box of the documentation: Ctrl+K opens it, the arrows choose, Enter goes there.

import MiniSearch from "minisearch";
import type { Found } from "./found.ts";

const box = document.querySelector<HTMLDialogElement>("[data-search]");
const field = box?.querySelector("input");
const list = box?.querySelector("ul");
const says = box?.querySelector("p");

let index: Promise<MiniSearch<Found>> | undefined;

const load = async () => {
  const answer = await fetch("/search.json");
  if (!answer.ok) throw new Error(`The index answered ${answer.status}`);
  const pages: Found[] = await answer.json();
  const search = new MiniSearch<Found>({
    fields: ["page", "heading", "text"],
    storeFields: ["page", "heading", "text"],
    searchOptions: {
      boost: { page: 4, heading: 3 },
      prefix: true,
      fuzzy: 0.15,
      combineWith: "AND",
    },
  });
  search.addAll(pages);
  return search;
};

/** The words around the first one that was found. */
const around = (text: string, terms: string[]) => {
  const places = terms
    .map((term) => text.toLowerCase().indexOf(term))
    .filter((place) => place >= 0);
  const from = places.length > 0 ? Math.max(0, Math.min(...places) - 30) : 0;
  const start = from === 0 ? 0 : text.indexOf(" ", from) + 1;
  return text.slice(start, start + 140);
};

if (box && field && list && says) {
  const links = () => [...list.querySelectorAll("a")];
  const choose = (place: number) => {
    links().forEach((link, at) => {
      link.toggleAttribute("data-on", at === place);
      if (at === place) link.scrollIntoView({ block: "nearest" });
    });
  };

  const draw = async () => {
    const words = field.value.trim();
    index ??= load();
    let search: MiniSearch<Found>;
    try {
      search = await index;
    } catch {
      index = undefined;
      says.textContent = "The search did not load. Type again to retry.";
      return;
    }
    // A slower answer to older words is of no use.
    if (field.value.trim() !== words) return;
    const found = words ? search.search(words).slice(0, 12) : [];
    list.replaceChildren(
      ...found.map((item) => {
        const row = document.createElement("li");
        const link = document.createElement("a");
        const name = document.createElement("b");
        const text = document.createElement("small");
        link.href = item.id;
        name.textContent = item.heading || item.page;
        if (item.heading) {
          const page = document.createElement("span");
          page.textContent = ` in ${item.page}`;
          name.append(page);
        }
        text.textContent = around(item.text, item.terms);
        link.append(name, text);
        row.append(link);
        return row;
      }),
    );
    choose(0);
    says.textContent =
      words && found.length === 0 ? `Nothing about “${words}” yet.` : "";
  };

  const open = () => {
    if (box.open) return;
    box.showModal();
    field.select();
    draw();
  };

  document.querySelector("[data-search-open]")?.addEventListener("click", open);
  document.addEventListener("keydown", (event) => {
    if (event.key.toLowerCase() !== "k" || !(event.ctrlKey || event.metaKey))
      return;
    event.preventDefault();
    open();
  });
  field.addEventListener("input", draw);
  field.addEventListener("keydown", (event) => {
    const all = links();
    const at = all.findIndex((link) => link.hasAttribute("data-on"));
    if (event.key === "ArrowDown") choose(Math.min(all.length - 1, at + 1));
    else if (event.key === "ArrowUp") choose(Math.max(0, at - 1));
    else if (event.key === "Enter") all[at]?.click();
    else return;
    event.preventDefault();
  });
  box.addEventListener("click", (event) => {
    // A press beside the box, or on a link, which may lead to this same page.
    const { target } = event;
    if (target === box || (target instanceof Element && target.closest("a")))
      box.close();
  });
}
