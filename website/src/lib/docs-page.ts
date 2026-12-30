// What a page of the documentation does by itself: a button on each block of code and one for the whole page, a link on
// each heading, and the section that is being read marked in the list beside it.

/** Says on the button how the copying went, for a moment. */
const tell = async (button: HTMLElement, copying: Promise<void>) => {
  const name = button.textContent;
  button.textContent = await copying.then(
    () => "Copied",
    () => "Not copied",
  );
  setTimeout(() => {
    button.textContent = name;
  }, 1800);
};

for (const block of document.querySelectorAll<HTMLElement>("main pre")) {
  const holder = document.createElement("div");
  holder.className = "code";
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Copy";
  button.addEventListener("click", () =>
    tell(button, navigator.clipboard.writeText(block.textContent ?? "")),
  );
  block.replaceWith(holder);
  holder.append(block, button);
}

const copyPage = document.querySelector<HTMLElement>("[data-copy-page]");
const markdown = async (address: string) => {
  const answer = await fetch(address);
  if (!answer.ok) throw new Error(`The page answered ${answer.status}`);
  return new Blob([await answer.text()], { type: "text/plain" });
};
copyPage?.addEventListener("click", () =>
  tell(
    copyPage,
    // Handed over before it has loaded: Safari lets a page copy only in the click itself.
    navigator.clipboard.write([
      new ClipboardItem({
        "text/plain": markdown(copyPage.dataset.copyPage ?? ""),
      }),
    ]),
  ),
);

for (const heading of document.querySelectorAll<HTMLElement>(
  ".prose :is(h2, h3)[id]",
)) {
  const link = document.createElement("a");
  link.className = "anchor";
  link.href = `#${heading.id}`;
  link.textContent = "#";
  link.ariaLabel = `Link to ${heading.textContent}`;
  heading.append(link);
}

const links = [
  ...document.querySelectorAll<HTMLAnchorElement>("[data-here] a"),
];
const headings = links.flatMap(
  (link) => document.getElementById(link.hash.slice(1)) ?? [],
);
const mark = () => {
  const passed = headings.filter(
    (heading) => heading.getBoundingClientRect().top < 140,
  );
  const atEnd =
    scrollY > 0 &&
    innerHeight + scrollY >= document.documentElement.scrollHeight - 4;
  const now = atEnd ? headings.at(-1) : (passed.at(-1) ?? headings[0]);
  for (const link of links) {
    if (link.hash === `#${now?.id}`) link.ariaCurrent = "true";
    else link.ariaCurrent = null;
  }
};
if (links.length > 0) {
  addEventListener("scroll", mark, { passive: true });
  mark();
}

// The menu keeps the page that is open in sight.
const side = document.querySelector<HTMLElement>(".side");
const here = side?.querySelector<HTMLElement>("[aria-current]");
if (side && here && here.offsetTop > side.clientHeight - 80)
  side.scrollTop = here.offsetTop - side.clientHeight / 2;
