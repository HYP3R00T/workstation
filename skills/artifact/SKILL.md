---
name: artifact
description: 'Make a page to look at and talk about: a mock-up, two designs to choose from, slides, an explanation, a document. Temporary, beside the chat, and never in the project. Read before you write one.'
metadata:
  version: "1.2.0"
---

# Artifacts

An artifact is one HTML page, or one document in Markdown, that you show beside the chat with `show_artifact`. The person looks at it, uses it, points at a part and says what works and what does not; you change it and show it again. It is for thinking together before anything is made for real, so it never goes in the project's folders or its git.

**Not for:** a short table, a chart or a choice (`show_card`), something to keep on Home (a widget), an app to work in (a studio), or a change to the project's own pages, which you make there and look at with `browser`.

## Make one

1. **Write the file** in your scratch folder, with a name that says what it is, such as `booking-page.html`. The tool names that folder when you have none.
2. **Show it:** `show_artifact` with the file and a title. You get a picture and what looks broken, at desktop and phone size.
3. **Look at the picture** as the person would. Mend what is broken or ugly and show it again before you say it is ready. Ask for the picture at phone size when the layout is not plain.
4. **Say little:** what it is and what you would choose, in a sentence or two. The page speaks for itself.

## Change one

Edit the same file and show it again with a `note` of what is new, such as "Shorter heading". That is the next version; the person can go back to any. What they pointed at comes with their message: change that, and leave the rest as it was. When they went back to an older version you are told so; read your file again first.

When they like it and want it in the project, build it there in the project's own way. The artifact is the picture of what they want, not code to copy.

## What the page may do

- Everything is in the one file: styles, scripts, pictures as `data:` addresses. It has no network, so no fonts, scripts or pictures from other sites, no `localStorage`, and links go nowhere. Use fonts that are on every computer, or put one in as `data:`.
- Scripts run. Make the parts that matter work: tabs, a filter, a form that says what it would do. Leave out what only pretends to work, or say in the chat that it does.
- It is seen half a window wide, over the whole window, and at 390 pixels. It must read well at each, without scrolling sideways. Slides keep their own shape instead.
- It has its own background and text colors: the app gives it none. Follow light and dark only when what you show would.
- Under 5 MB.

## Documents

When what matters is the text, such as a plan, a proposal, a report, notes or a guide, write a Markdown file, `name.md`, and show that. It is laid out for reading, follows light and dark, and is a file the person can take along. Everything above about showing and changing one holds.

- GitHub's kind of Markdown: headings, lists, tables, checkboxes, footnotes, code. Links open in the browser, and `[Costs](#costs)` goes to a heading.
- HTML in it is shown as text, and diagrams and formulas are not drawn. When it needs those, or a layout of its own, make a page.
- Pictures only as `data:` addresses.
- Begin with one `#` title, then with what the reader most needs to know. Prose over lists of fragments, headings that say something, a table only for what is compared.

## Make it worth looking at

- **Begin with what it is about.** Take colors, type and pictures from the subject and from the project itself: when the project has a look, read its styles and use them, so that the mock-up is of that project and not of any.
- **Real words.** Names, prices and sentences that could be true, never "Lorem ipsum" or "Feature one". Say in the chat that they are made up, and never invent a fact the person might take as one.
- **Decide.** One strong idea, carried through, and the rest quiet. Few sizes of type, clear steps between them, lines under 80 characters, room around what matters.
- **Avoid what every generated page has:** purple gradients, cards in rows of three, an icon over each heading, capitals as labels, a colored word in the headline, emoji as icons, everything centered.
- **Two ideas or more** go on one page with a way to switch between them, each named by what makes it different, and really different. Say which you would choose and why.
- Words can be read against what is behind them, buttons and fields have names, the focus can be seen, and nothing moves when the person asked their computer for less motion.

## Slides

A presentation is an artifact too: one page with one slide on the screen at a time. A slide is always 16:9, as large as fits, with the page's own color around it. Use another shape only when the person asks for one. Begin with this:

```html
<style>
  body { margin: 0; background: #101418; color: #f4f4f2 }
  .slide { display: none; position: fixed; inset: 0; margin: auto; box-sizing: border-box; overflow: hidden;
    width: min(100vw, 100dvh * 16 / 9); aspect-ratio: 16 / 9; container-type: inline-size }
  .slide.on { display: block }
  .slide > * { margin-inline: 6cqw } .slide h1 { font-size: 6cqw } .slide p { font-size: 2.4cqw }
  nav { position: fixed; right: 12px; bottom: 12px }
  @page { size: 13.333in 7.5in; margin: 0 }
  @media print {
    * { print-color-adjust: exact }
    .slide { display: block; position: relative; width: 13.333in; height: 7.5in; break-after: page }
    .slide:last-of-type { break-after: auto }
    nav { display: none }
  }
</style>
<section class="slide on">…</section>
<section class="slide">…</section>
<nav><button aria-label="Back">‹</button> <span></span> <button aria-label="Next">›</button></nav>
<script>
  const slides = [...document.querySelectorAll(".slide")];
  const [back, next] = document.querySelectorAll("nav button");
  let at = 0;
  const go = (to) => {
    at = Math.max(0, Math.min(slides.length - 1, to));
    slides.forEach((slide, n) => slide.classList.toggle("on", n === at));
    document.querySelector("nav span").textContent = `${at + 1} / ${slides.length}`;
  };
  back.onclick = () => go(at - 1);
  next.onclick = () => go(at + 1);
  addEventListener("keydown", ({ key }) => {
    if (key === "ArrowRight" || key === "PageDown") go(at + 1);
    if (key === "ArrowLeft" || key === "PageUp") go(at - 1);
  });
  go(0);
</script>
```

- Sizes of type, space and pictures inside a slide are in `cqw`, hundredths of the slide's width, so that it is the same slide at every size. No text under `1.6cqw`. What does not fit is cut off: say less, or make another slide.
- One thought to a slide, said by its heading as a sentence: "It paid for itself in month nine", not "Costs". A number or a picture before a list.
- Printed, or saved as a PDF from a browser, each slide is a page of its own.
