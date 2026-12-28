// The message box of the opening: it writes the chosen request, and tells the night below which one it is.

import { calm } from "../lib/calm.ts";
import { NIGHTS } from "./nights.ts";

export const CHOSEN = "night-chosen";

export const request = () => {
  const form = document.querySelector<HTMLFormElement>("#request");
  const line = form?.querySelector<HTMLElement>("[data-types]");
  const spoken = form?.querySelector<HTMLElement>("[data-says]");
  if (!form || !line || !spoken) return;

  let timer = 0;
  const write = (text: string, wait: number) => {
    clearTimeout(timer);
    spoken.textContent = text;
    if (calm) {
      line.textContent = text;
      return;
    }
    let letters = 0;
    const next = () => {
      letters += 1;
      line.textContent = text.slice(0, letters);
      if (letters < text.length)
        timer = window.setTimeout(next, 16 + Math.random() * 26);
    };
    line.textContent = "";
    timer = window.setTimeout(next, wait);
  };

  const chosen = () => Number(new FormData(form).get("night") ?? 0);
  form.addEventListener("change", () => {
    write(NIGHTS[chosen()]?.request ?? "", 80);
    document.dispatchEvent(new CustomEvent(CHOSEN, { detail: chosen() }));
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    document
      .querySelector("#night")
      ?.scrollIntoView({ behavior: calm ? "auto" : "smooth" });
  });

  write(NIGHTS[chosen()]?.request ?? "", 700);
};
