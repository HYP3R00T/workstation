// The first screen: draws what the app says, and passes on the one button.
import type { Screen, ScreenBridge } from "../bridge.ts";

const bridge = (window as unknown as { workstationScreen: ScreenBridge })
  .workstationScreen;

const at = <T extends HTMLElement>(id: string) =>
  document.getElementById(id) as T;

let shown: Screen | undefined;

function draw(screen: Screen): void {
  shown = screen;
  at("title").textContent = screen.title;
  at("text").textContent = screen.text;
  at("note").textContent = screen.note ?? "";
  at("note").hidden = screen.note === undefined || screen.busy !== undefined;
  at("commands").textContent = (screen.commands ?? []).join("\n");
  at("commands").hidden = screen.commands === undefined;
  at("problem").textContent = screen.problem ?? "";
  at("problem").hidden = screen.problem === undefined;
  at("busy").hidden = screen.busy === undefined;
  at("busy-text").textContent = screen.busy?.text ?? "";
  const part = at<HTMLProgressElement>("part");
  if (screen.busy?.part === undefined) part.removeAttribute("value");
  else part.value = screen.busy.part;
  const button = at("button");
  button.hidden = screen.button === undefined || screen.busy !== undefined;
  if (screen.button !== undefined) button.textContent = screen.button.label;
  if (!button.hidden) button.focus();
}

at("button").addEventListener("click", () => {
  if (shown?.button !== undefined) void bridge.do(shown.button.deed);
});
bridge.onChange(draw);
void bridge.now().then(draw);
