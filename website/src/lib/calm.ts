/** Whether the visitor asked their system for less movement. */
export const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

export const clamp = (value: number, low = 0, high = 1) =>
  Math.min(high, Math.max(low, value));

/** Calls `draw` at most once a frame while the page scrolls or changes its size, and once at the start. */
export const onScroll = (draw: () => void) => {
  let waits = false;
  const ask = () => {
    if (waits) return;
    waits = true;
    requestAnimationFrame(() => {
      waits = false;
      draw();
    });
  };
  addEventListener("scroll", ask, { passive: true });
  addEventListener("resize", ask);
  draw();
};
