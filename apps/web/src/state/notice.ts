// Toasts: a short message in the corner of the window about something that was just done or just happened, with one
// thing to do about it. `components/Toasts.tsx` draws them.
import { toast } from "@workstation/ui";

export type Notice = {
  /** Another notice with the same one takes its place, and `takeBack` takes it away. */
  id?: string;
  /** What it is about, over the text. */
  title?: string;
  text: string;
  isError?: boolean;
  icon?: "info" | "success" | "warning" | "error";
  action?: { label: string; run: () => void };
  /** Until it is closed or taken back, not for a few seconds. */
  stays?: boolean;
};

const STAYS_MS = 8_000;

/** Shows a toast. Its time stands still while the pointer is on it and while the window is not in front. */
export function notify({
  id,
  title,
  text,
  isError = false,
  icon = isError ? "error" : undefined,
  action,
  stays = false,
}: Notice): void {
  const shown = toast.add({
    ...(id === undefined ? {} : { id }),
    title: title ?? text,
    description: title === undefined ? undefined : text,
    type: icon,
    timeout: stays ? 0 : STAYS_MS,
    priority: isError ? "high" : "low",
    actionProps:
      action === undefined
        ? undefined
        : {
            children: action.label,
            onClick: () => {
              toast.close(shown);
              action.run();
            },
          },
  });
}

export const takeBack = (id: string): void => toast.close(id);

export const takeBackAll = (): void => toast.close();
