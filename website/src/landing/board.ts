// The board studio of the landing page. A press moves a card on, and the agent moves one of its own soon after.

import { calm } from "../lib/calm.ts";
import { BOARD } from "./board-cards.ts";

const titleOf = (card: HTMLElement) =>
  card.querySelector("b")?.textContent ?? "";

export const board = () => {
  const studio = document.querySelector<HTMLElement>("[data-board]");
  const lead = studio
    ?.closest("[data-project]")
    ?.querySelector<HTMLElement>("[data-lead]");
  if (!studio || !lead) return;
  const columns = [...studio.querySelectorAll<HTMLElement>("[data-column]")];

  /** Puts the card in the next column, or from the last back in the first, and slides it there. */
  const move = (card: HTMLElement) => {
    const from = columns.findIndex((column) => column.contains(card));
    const to = (from + 1) % columns.length;
    const before = card.getBoundingClientRect();
    columns[to]?.prepend(card);
    const after = card.getBoundingClientRect();
    if (!calm)
      card.animate(
        [
          {
            translate: `${before.left - after.left}px ${before.top - after.top}px`,
          },
          { translate: "0 0" },
        ],
        { duration: 450, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" },
      );
    return BOARD[to]?.name ?? "";
  };

  let timer = 0;
  studio.addEventListener("click", (event) => {
    const card =
      event.target instanceof Element ? event.target.closest("button") : null;
    if (!card) return;
    delete card.dataset.by;
    const place = move(card);
    card.focus({ preventScroll: true });
    lead.textContent = `You moved “${titleOf(card)}” to ${place}.`;

    clearTimeout(timer);
    timer = window.setTimeout(() => {
      const next = columns[1]?.querySelector<HTMLElement>("[data-who=Agent]");
      if (!next) return;
      for (const other of studio.querySelectorAll<HTMLElement>("[data-by]"))
        delete other.dataset.by;
      next.dataset.by = "agent";
      move(next);
      lead.textContent = `“${titleOf(next)}” is finished, so I moved it to Done.`;
    }, 1600);
  });
};
