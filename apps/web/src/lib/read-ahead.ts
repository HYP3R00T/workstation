// Loading what a click will show before the click: while the pointer rests on a button, and at the latest when it is
// pressed. What is loaded this way is only ever read: nothing may start, count as seen or cost tokens by pointing at it.

/** Long enough that a pointer passing over a list loads nothing. */
const REST_MS = 50;

let resting: ReturnType<typeof setTimeout> | undefined;

/** The handlers for a button that shows what `load` gets. `load` is called often and must skip what it just got. */
export const ahead = (load: () => void) => ({
  onPointerEnter: () => {
    clearTimeout(resting);
    resting = setTimeout(load, REST_MS);
  },
  onPointerLeave: () => clearTimeout(resting),
  onPointerDown: () => {
    clearTimeout(resting);
    load();
  },
});
