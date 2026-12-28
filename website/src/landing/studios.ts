// Which of the two studios shows, and whether it is open yet. Scrolling does it, and so does a press on a tab.

import { calm, clamp, onScroll } from "../lib/calm.ts";

/** How far through the section the studio opens, and the second one takes over. */
const OPENS = 0.12;
const SECOND = 0.6;

export const studios = () => {
  const section = document.querySelector<HTMLElement>("#studios");
  const app = section?.querySelector<HTMLElement>("[data-app]");
  if (!section || !app) return;
  const tabs = [...section.querySelectorAll<HTMLElement>("[role=tab]")];

  const show = (index: number) => {
    section.dataset.tab = String(index);
    tabs.forEach((tab, place) => {
      tab.ariaSelected = String(place === index);
    });
  };

  let was = -1;
  onScroll(() => {
    const { top, height } = section.getBoundingClientRect();
    if (innerWidth < 900) return;
    const progress = clamp(-top / (height - innerHeight));
    app.toggleAttribute("data-closed", !calm && progress < OPENS);
    const index = progress < SECOND ? 0 : 1;
    if (index !== was) show(index);
    was = index;
  });

  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => {
      show(index);
      if (innerWidth < 900) return;
      const { top, height } = section.getBoundingClientRect();
      scrollTo({
        top: scrollY + top + (height - innerHeight) * (index ? 0.8 : 0.35),
        behavior: calm ? "auto" : "smooth",
      });
    });
  });
};
