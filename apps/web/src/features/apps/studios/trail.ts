// The way the person took through each studio, so that back and forward (a mouse's side buttons, Alt+Left) stay in a
// studio while they use it. They use it from their first press in it until they go elsewhere; before that, and
// everywhere else, back and forward go through the places of the app (features/apps/navigation), where a studio is one
// stop.
import type { StudioView } from "./runtime.ts";

/** A screen, and where its own page was (src/studio-frame/history.ts): 0 is how it opened. */
type Step = { view: StudioView; inner: number };
type Trail = { steps: Step[]; at: number };

const MOST_STEPS = 200;

export type Trails = ReturnType<typeof trailsWith>;

/** `open` shows a screen, and `turn` has a studio's page go to one of its own places. */
export function trailsWith(
  open: (view: StudioView) => void,
  turn: (studio: string, inner: number) => void,
) {
  const trails = new Map<string, Trail>();
  /** The studio on screen, and whether the person uses it. */
  let here: string | undefined;
  let used = false;

  const add = (trail: Trail, step: Step) => {
    const before = trail.steps.slice(0, trail.at + 1);
    trail.steps = [...before, step].slice(-MOST_STEPS);
    trail.at = trail.steps.length - 1;
  };

  return {
    /** Says which studio screen shows now, if any. */
    show(view: StudioView | undefined): void {
      const stays = view !== undefined && view.studio === here;
      here = view?.studio;
      if (!stays) used = false;
      if (view === undefined) return;
      const trail = trails.get(view.studio);
      const now = trail?.steps[trail.at];
      if (trail === undefined || now === undefined) {
        trails.set(view.studio, { steps: [{ view, inner: 0 }], at: 0 });
        return;
      }
      if (sameView(now.view, view)) return;
      add(trail, { view, inner: now.inner });
      // Going from one of its screens to another is using it, also from the menu in the status bar.
      if (stays) used = true;
    },
    /** The person pressed something in it. */
    use(studio: string): void {
      if (studio === here) used = true;
    },
    /** Its page went to a new place of its own. */
    moved(studio: string, inner: number): void {
      const trail = trails.get(studio);
      const now = trail?.steps[trail.at];
      if (trail !== undefined && now !== undefined)
        add(trail, { view: now.view, inner });
    },
    /** Its page opened anew, so the places it had in itself are gone. */
    renew(studio: string): void {
      const trail = trails.get(studio);
      const now = trail?.steps[trail.at];
      if (trail === undefined || now === undefined) return;
      const alone = (steps: Step[]) =>
        steps
          .map(({ view }) => ({ view, inner: 0 }))
          .filter(
            ({ view }, at, all) =>
              at === 0 || !sameView(view, (all[at - 1] as Step).view),
          );
      const before = alone(trail.steps.slice(0, trail.at + 1));
      trail.steps = alone(trail.steps);
      trail.at = before.length - 1;
    },
    /** Goes `by` steps in the studio the person uses. False when they use none; at its first or last page it stays. */
    go(by: number): boolean {
      if (here === undefined || !used) return false;
      this.goIn(here, by);
      return true;
    },
    /** The same for the studio itself, whose page asked for it. */
    goIn(studio: string, by: number): void {
      const trail = trails.get(studio);
      const from = trail?.steps[trail.at];
      const to = trail?.steps[trail.at + by];
      if (studio !== here || trail === undefined) return;
      if (from === undefined || to === undefined) return;
      trail.at += by;
      if (!sameView(from.view, to.view)) open(to.view);
      if (from.inner !== to.inner) turn(studio, to.inner);
    },
  };
}

const sameView = (one: StudioView, other: StudioView): boolean =>
  one.studio === other.studio &&
  one.screen === other.screen &&
  new URLSearchParams(one.params).toString() ===
    new URLSearchParams(other.params).toString();
