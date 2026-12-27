// The message box last used.
import { usedSide } from "./used-side.ts";

/** Focuses it: of two conversations side by side, the one the person is with. */
export function focusChatInput(): void {
  const box = '[data-focus="chatInput"]';
  const own = document.querySelector<HTMLElement>(
    `[data-side="${usedSide.get()}"] ${box}`,
  );
  (own ?? document.querySelector<HTMLElement>(box))?.focus();
}
