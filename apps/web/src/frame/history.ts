// `history` for a studio's page. The browser has one history for the app and all its frames, so what a studio put there
// would lie between the places of the app. Here a studio's page has one of its own: `pushState`, `back`, `popstate` and
// links to a `#` work as in any browser, and the app goes back and forward in it (features/apps/studios/trail.ts).
import type { FromFrame } from "@/features/apps/studios/frame-words.ts";

type Place = { state: unknown; url: string };

/** Gives what goes to one of the page's places; `say` tells the app of a new one. */
export function ownHistory(
  say: (message: FromFrame) => void,
): (to: number) => void {
  const replace = history.replaceState.bind(history);
  let at = 0;
  let last = 0;
  const places = new Map<number, Place>([
    [0, { state: history.state, url: location.href }],
  ]);
  const keep = () =>
    places.set(at, { state: history.state, url: location.href });
  const add = () => {
    at = ++last;
    keep();
    say({ say: "moved", to: at });
  };
  const go = (by = 0) => {
    if (by !== 0) say({ say: "back", by });
  };
  Object.assign(history, {
    replaceState: (
      state: unknown,
      title: string,
      url?: string | URL | null,
    ) => {
      replace(state, title, url);
      keep();
    },
    pushState: (state: unknown, title: string, url?: string | URL | null) => {
      replace(state, title, url);
      add();
    },
    back: () => go(-1),
    forward: () => go(1),
    go,
  });
  // The page set `location.hash` itself.
  window.addEventListener("hashchange", () => {
    if (location.href !== places.get(at)?.url) add();
  });
  document.addEventListener("click", (event) => {
    const link = (event.target as Element | null)?.closest?.("a[href]");
    if (!(link instanceof HTMLAnchorElement) || event.defaultPrevented) return;
    if (event.button !== 0 || event.ctrlKey || event.metaKey) return;
    const [page, hash] = link.href.split("#");
    if (hash === undefined || page !== location.href.split("#")[0]) return;
    event.preventDefault();
    // It goes there as the link would, without an entry in the browser's history; `hashchange` then adds the place.
    location.replace(link.href);
  });
  return (to) => {
    const place = places.get(to);
    if (place === undefined) return;
    const oldURL = location.href;
    at = to;
    replace(place.state, "", place.url);
    window.dispatchEvent(new PopStateEvent("popstate", { state: place.state }));
    if (oldURL.split("#")[1] === place.url.split("#")[1]) return;
    window.dispatchEvent(
      new HashChangeEvent("hashchange", { oldURL, newURL: place.url }),
    );
    const id = decodeURIComponent(location.hash.slice(1));
    if (id !== "") document.getElementById(id)?.scrollIntoView();
  };
}
