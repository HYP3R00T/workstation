// The video studio of the landing page: it plays, takes notes on its timeline, and has the agent make the next cut.

import { calm } from "../lib/calm.ts";
import { clockOf, LENGTH, NOTES, YOURS } from "./video-notes.ts";

export const video = () => {
  const studio = document.querySelector<HTMLElement>("[data-video]");
  const lead = studio
    ?.closest("[data-project]")
    ?.querySelector<HTMLElement>("[data-lead]");
  const find = (name: string) =>
    studio?.querySelector<HTMLElement>(`[data-${name}]`);
  const track = find("track");
  const head = find("head");
  const now = find("now");
  const pins = find("pins");
  const list = find("notes");
  const cut = studio?.querySelector<HTMLButtonElement>("[data-cut]");
  if (!studio || !lead || !track || !head || !now || !pins || !list || !cut)
    return;

  let second = 0;
  let cuts = 2;
  let notes = [...NOTES];
  let yours = 0;

  const drawTime = () => {
    head.style.left = `${(second / LENGTH) * 100}%`;
    now.textContent = `Cut ${cuts}, ${clockOf(second)}`;
  };
  const drawNotes = () => {
    pins.replaceChildren(
      ...notes.map(({ at }) => {
        const pin = document.createElement("i");
        pin.className = "pin";
        pin.style.left = `${(at / LENGTH) * 100}%`;
        return pin;
      }),
    );
    list.replaceChildren(
      ...notes.map(({ at, text }) => {
        const item = document.createElement("li");
        const time = document.createElement("span");
        time.textContent = clockOf(at);
        item.append(time, text);
        return item;
      }),
    );
  };

  track.addEventListener("click", (event) => {
    const box = track.getBoundingClientRect();
    // A press with the keyboard has no place of its own: it is for the moment that plays.
    const at =
      event.detail === 0
        ? second
        : ((event.clientX - box.left) / box.width) * LENGTH;
    const text = YOURS[yours % YOURS.length] ?? "";
    yours += 1;
    notes = [...notes, { at, text }].sort((a, b) => a.at - b.at).slice(-6);
    second = at;
    drawTime();
    drawNotes();
    lead.textContent = `I see your note at ${clockOf(at)}. It goes into the next cut.`;
  });

  cut.addEventListener("click", () => {
    if (notes.length === 0) {
      lead.textContent = "There is no note to work from. Pin one first.";
      return;
    }
    const count = notes.length;
    cut.disabled = true;
    lead.textContent = `Working through ${count === 1 ? "your note" : `your ${count} notes`}. The new cut comes here when it is done.`;
    setTimeout(() => {
      cuts += 1;
      notes = [];
      second = 0;
      drawTime();
      drawNotes();
      cut.disabled = false;
      lead.textContent = `Cut ${cuts} is ready, with ${count === 1 ? "that change" : `all ${count} changes`}. Cut ${cuts - 1} is still there if you want it back.`;
    }, 2200);
  });

  drawTime();
  if (!calm)
    setInterval(() => {
      if (document.hidden || studio.offsetParent === null) return;
      second = (second + 0.25) % LENGTH;
      drawTime();
    }, 250);
};
