// Whether things should hold still: the system asks for less motion, or Appearance does. CSS follows both by itself;
// this is for what a script moves.
export function movesLess(): boolean {
  return (
    document.documentElement.dataset.motion === "reduced" ||
    matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}
