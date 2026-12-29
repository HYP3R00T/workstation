// Where the cards of a page go: each in turn to the highest place it fits, so that cards of different heights stand close
// together and a small one fills a gap. Heights that differ by little are evened out, so that cards end on one line where
// they nearly do.

export type Card = {
  id: string;
  /** In twelfths of the page. */
  width: number;
  /** In pixels. */
  height: number;
  /** It keeps its height: someone chose it. */
  fixed?: boolean | undefined;
};

export type Spot = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
};

const COLUMNS = 12;
/** Between two cards, in pixels. */
export const GAP = 12;
/** The most a card grows to end where its neighbour does: about two lines. */
const EVEN = 60;
/** Narrower than this, a page has one column; narrower than the other, two. */
const ONE_COLUMN = 576;
const TWO_COLUMNS = 896;

/** The width a card takes on a page of this many pixels. */
export function widthOn(page: number, width: number): number {
  if (page < ONE_COLUMN) return COLUMNS;
  if (page < TWO_COLUMNS) return width > 6 ? COLUMNS : 6;
  return width;
}

type Placed = Spot & { least: number; fixed: boolean };

const bottom = ({ y, height }: Spot) => y + height + GAP;

const overlap = (a: Spot, b: Spot) =>
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < bottom(b) &&
  b.y < bottom(a);

export function pack(cards: readonly Card[]): Spot[] {
  const placed: Placed[] = [];
  const free = (spot: Spot, but?: Spot) =>
    placed.every((other) => other === but || !overlap(spot, other));
  /** The card made as high as ends at `to`, or undefined where it cannot. */
  const grown = (card: Placed, to: number): Placed | undefined => {
    const height = to - GAP - card.y;
    const next = { ...card, height };
    return !card.fixed && height - card.least <= EVEN && free(next, card)
      ? next
      : undefined;
  };
  const replace = (card: Placed, next: Placed) => {
    placed[placed.indexOf(card)] = next;
  };
  /** Cards right above a spot that end a little over it. */
  const above = (spot: Spot, y: number) =>
    placed.filter(
      (card) =>
        card.x < spot.x + spot.width &&
        spot.x < card.x + card.width &&
        bottom(card) < y &&
        bottom(card) >= y - EVEN,
    );
  for (const { id, width, height, fixed = false } of cards) {
    const xs = [
      ...new Set([
        ...Array.from(
          { length: Math.floor(COLUMNS / width) },
          (_, at) => at * width,
        ),
        COLUMNS - width,
        ...placed.map((card) => card.x + card.width),
      ]),
    ].filter((x) => x + width <= COLUMNS);
    const ys = [...new Set([0, ...placed.map(bottom)])].sort((a, b) => a - b);
    const spots = xs.flatMap((x) => {
      const y = ys.find((y) => free({ id, x, y, width, height }));
      return y === undefined ? [] : [{ id, x, y, width, height }];
    });
    const highest = Math.min(...spots.map(({ y }) => y));
    /** 0 under a card that is about as wide, 1 in step with cards of this width, 2 elsewhere. */
    const step = (x: number, y: number) =>
      placed.some(
        (card) =>
          card.x === x &&
          bottom(card) === y &&
          card.width >= width &&
          card.width <= width + 1,
      )
        ? 0
        : x % width === 0
          ? 1
          : 2;
    // Of places about as high, the one that lines up best, then the leftmost.
    const [spot] = spots
      .filter(({ y }) => y <= highest + EVEN)
      .sort((a, b) => step(a.x, a.y) - step(b.x, b.y) || a.x - b.x);
    if (spot === undefined) continue;
    // A little lower, where a neighbour begins, when the cards above can reach there.
    const line = ys.findLast((y) => y > spot.y && y <= spot.y + EVEN);
    if (
      line !== undefined &&
      free({ ...spot, y: line }) &&
      above(spot, line).every((card) => grown(card, line) !== undefined)
    )
      spot.y = line;
    for (const card of above(spot, spot.y)) {
      const next = grown(card, spot.y);
      if (next !== undefined) replace(card, next);
    }
    placed.push({ ...spot, least: height, fixed });
  }
  const end = Math.max(0, ...placed.map(bottom));
  for (const card of [...placed]) {
    const next = bottom(card) < end ? grown(card, end) : undefined;
    if (next !== undefined) replace(card, next);
  }
  return placed.map(({ id, x, y, width, height }) => ({
    id,
    x,
    y,
    width,
    height,
  }));
}
