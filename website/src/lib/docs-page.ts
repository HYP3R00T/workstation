// What a page of the documentation does by itself: a button on each block of code, and the section that is being read
// marked in the list beside it.

for (const block of document.querySelectorAll<HTMLElement>("main pre")) {
  const holder = document.createElement("div");
  holder.className = "code";
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Copy";
  button.addEventListener("click", async () => {
    button.textContent = await navigator.clipboard
      .writeText(block.textContent ?? "")
      .then(
        () => "Copied",
        () => "Not copied",
      );
    setTimeout(() => {
      button.textContent = "Copy";
    }, 1800);
  });
  block.replaceWith(holder);
  holder.append(block, button);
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
