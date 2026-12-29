// The schedule open in the Schedules page's panel; a Coming up row sets it before it opens the page.
import { createStore } from "@/lib/store.ts";

export const chosenSchedule = createStore<string | undefined>(undefined);
