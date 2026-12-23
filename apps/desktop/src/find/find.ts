// The bar that finds text in the page. It only passes on what is typed and pressed; the app searches (find-bar.ts).
import type { FindBridge } from "../bridge.ts";

const { workstationFind: app } = window as unknown as {
  workstationFind: FindBridge;
};
const part = <T extends HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const text = part<HTMLInputElement>("text");
const count = part<HTMLOutputElement>("count");

text.addEventListener("input", () => app.look(text.value, "new"));
const next = () => app.look(text.value, "next");
const previous = () => app.look(text.value, "previous");
part("next").addEventListener("click", next);
part("previous").addEventListener("click", previous);
part("close").addEventListener("click", () => app.close());

addEventListener("keydown", (event) => {
  if (event.key === "Escape") app.close();
  else if (event.key === "Enter" && event.target === text)
    (event.shiftKey ? previous : next)();
  else if (event.key.toLowerCase() === "f" && event.ctrlKey) text.select();
  else return;
  event.preventDefault();
});

app.onCount(({ at, all }) => {
  count.value = text.value === "" ? "" : all === 0 ? "None" : `${at}/${all}`;
});
app.onOpen((colours) => {
  for (const [name, value] of Object.entries(colours))
    document.documentElement.style.setProperty(`--${name}`, value);
  text.focus();
  text.select();
});
