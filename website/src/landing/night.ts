// Moves the night along: which scene shows, what in it has appeared, and what the workers say, all by how far the page
// is scrolled.

import { calm, clamp, onScroll } from "../lib/calm.ts";
import { NIGHTS } from "./nights.ts";
import { CHOSEN } from "./request.ts";

const SKIES = ["dusk", "dusk", "night", "night", "dawn"];

const all = (root: ParentNode, selector: string) => [
  ...root.querySelectorAll<HTMLElement>(selector),
];

export const night = () => {
  const section = document.querySelector<HTMLElement>("#night");
  const clock = section?.querySelector<HTMLElement>("[data-clock]");
  if (!section || !clock) return;
  const chapters = all(section, "[data-chapter]");
  const scenes = all(section, "[data-scene]");
  const skies = all(section, "[data-sky]");

  const draw = () => {
    const narrow = innerWidth < 900;
    // A chapter is the one read once its top has passed this line.
    const line = innerHeight * (narrow ? 0.74 : 0.55);
    let now = 0;
    let progress = 0;
    chapters.forEach((chapter, index) => {
      const { top, height } = chapter.getBoundingClientRect();
      if (top >= line) return;
      now = index;
      progress = clamp((line - top) / (height * (narrow ? 0.24 : 0.62)));
    });

    scenes.forEach((scene, index) => {
      scene.toggleAttribute("data-on", index === now);
    });
    for (const sky of skies)
      sky.toggleAttribute("data-on", sky.dataset.sky === SKIES[now]);
    clock.textContent = chapters[now]?.dataset.chapter ?? "";

    const scene = scenes[now];
    if (!scene) return;
    const shown = all(
      scene,
      `[data-of="${section.dataset.night}"] [data-item]`,
    );
    shown.forEach((item, index) => {
      item.toggleAttribute(
        "data-in",
        calm || progress >= (index / shown.length) * 0.5,
      );
    });
    for (const line of all(scene, "[data-steps]")) {
      const steps: string[] = JSON.parse(line.dataset.steps ?? "[]");
      const step = steps[Math.min(3, Math.floor(progress * 4))] ?? "";
      if (line.textContent !== step) line.textContent = step;
    }
  };

  const pick = (choice: string) => {
    section.dataset.pick = choice;
    for (const button of all(section, "[data-choice]"))
      button.ariaPressed = String(button.dataset.choice === choice);
    for (const said of all(section, ".answered"))
      said.textContent =
        "Answered. The agent carries on from where it stopped.";
  };
  for (const button of all(section, "[data-choice]"))
    button.addEventListener("click", () => pick(button.dataset.choice ?? "b"));

  const show = (index: number) => {
    if (!NIGHTS[index]) return;
    section.dataset.night = String(index);
    draw();
  };
  document.addEventListener(CHOSEN, (event) => {
    if (event instanceof CustomEvent) show(event.detail);
  });
  // A browser that comes back to the page keeps the choice made at the top.
  const kept = document.querySelector<HTMLInputElement>(
    "#request input:checked",
  );
  show(Number(kept?.value ?? 0));
  onScroll(draw);
};
