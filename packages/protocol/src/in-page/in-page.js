// What an agent sees of a page, and how it names what it uses there. This file runs in the page, in a script world of
// its own (chromium.ts), so the page's scripts can neither see nor change it. Everything it returns is the page's words.
(() => {
  const refs = new WeakMap();
  const byRef = new Map();
  let last = 0;

  const refOf = (item) => {
    let ref = refs.get(item);
    if (ref === undefined) {
      last += 1;
      ref = `e${last}`;
      refs.set(item, ref);
      byRef.set(ref, new WeakRef(item));
    }
    return ref;
  };
  const byName = (ref) => byRef.get(ref)?.deref();

  /** The words of it that a person can see. */
  const visible = (item) =>
    // biome-ignore lint/performance/useDomNodeTextContent: textContent also has the words that are hidden.
    item?.innerText;

  const clean = (text) => (text ?? "").replace(/\s+/g, " ").trim();
  const short = (text, most = 120) =>
    text.length > most ? `${text.slice(0, most)}…` : text;
  const quoted = (text) => JSON.stringify(short(clean(text)));

  const INPUTS = {
    button: "button",
    checkbox: "checkbox",
    file: "file",
    image: "button",
    radio: "radio",
    range: "slider",
    reset: "button",
    submit: "button",
  };
  const ROLES = {
    ARTICLE: "article",
    ASIDE: "aside",
    AUDIO: "audio",
    BUTTON: "button",
    CANVAS: "canvas",
    DIALOG: "dialog",
    FOOTER: "footer",
    FORM: "form",
    HEADER: "header",
    IFRAME: "frame",
    IMG: "image",
    LI: "item",
    MAIN: "main",
    NAV: "nav",
    OL: "list",
    SELECT: "select",
    SUMMARY: "button",
    TABLE: "table",
    TEXTAREA: "field",
    UL: "list",
    VIDEO: "video",
  };
  /** What a person can do something with. */
  const USED = new Set([
    "button",
    "checkbox",
    "combobox",
    "field",
    "file",
    "link",
    "menuitem",
    "option",
    "radio",
    "select",
    "slider",
    "switch",
    "tab",
    "textbox",
    "treeitem",
  ]);

  const roleOf = (item) => {
    const given = item.getAttribute("role")?.trim().split(/\s+/)[0];
    if (given === "presentation" || given === "none") return undefined;
    if (given) return given;
    if (/^H[1-6]$/.test(item.tagName)) return "heading";
    if (item.tagName === "A") return item.href ? "link" : undefined;
    if (item.tagName === "INPUT")
      return item.type === "hidden"
        ? undefined
        : (INPUTS[item.type] ?? "field");
    if (item.isContentEditable && !item.parentElement?.isContentEditable)
      return "field";
    return ROLES[item.tagName];
  };

  const named = (item) => {
    const ids = item.getAttribute("aria-labelledby")?.split(/\s+/) ?? [];
    const labels = [
      item.getAttribute("aria-label"),
      ids.map((id) => visible(item.ownerDocument.getElementById(id))).join(" "),
      ...[...(item.labels ?? [])].map(visible),
      item.getAttribute("alt"),
      item.getAttribute("title"),
      item.getAttribute("placeholder"),
      ["submit", "button", "reset"].includes(item.type) ? item.value : "",
    ];
    return labels.map(clean).filter((label) => label !== "");
  };
  /** All the names an agent may call it by: its labels and its own words. */
  const names = (item) =>
    [
      ...named(item),
      clean(visible(item)),
      clean(item.querySelector?.("img")?.alt),
    ].filter((name) => name !== "");

  const shows = (item) =>
    item.checkVisibility({ opacityProperty: true, visibilityProperty: true });

  const states = (item, role) => {
    const said = [];
    if (role === "heading")
      said.push(item.tagName.slice(1).replace(/\D/, "") || "2");
    if (item.disabled || item.getAttribute("aria-disabled") === "true")
      said.push("off");
    if (item.checked || item.getAttribute("aria-checked") === "true")
      said.push("checked");
    if (
      item.getAttribute("aria-selected") === "true" ||
      item.getAttribute("aria-pressed") === "true"
    )
      said.push("chosen");
    const open = item.getAttribute("aria-expanded");
    if (open !== null) said.push(open === "true" ? "open" : "closed");
    if (item.ownerDocument.activeElement === item) said.push("focus");
    if (role === "select" && item.selectedOptions)
      said.push(
        `value ${quoted([...item.selectedOptions].map((one) => one.label).join(", "))}`,
      );
    else if (item.type === "password")
      said.push(item.value === "" ? "empty" : "filled in");
    else if (
      (role === "field" || role === "slider") &&
      typeof item.value === "string" &&
      item.value !== ""
    )
      said.push(`value ${quoted(item.value)}`);
    return said;
  };

  const place = (item) => {
    const { x, y, width, height } = item.getBoundingClientRect();
    return `at ${Math.round(x)},${Math.round(y)} ${Math.round(width)}×${Math.round(height)}`;
  };

  const childrenOf = (item) =>
    item.tagName === "SLOT"
      ? item.assignedNodes().length > 0
        ? item.assignedNodes()
        : item.childNodes
      : (item.shadowRoot ?? item).childNodes;

  /** The page as lines: what each thing is, what it is called, and a ref for what can be used. */
  const lines = (from, { boxes = false } = {}) => {
    const out = [];
    const walk = (node, depth) => {
      if (out.length > 3000) return;
      if (node.nodeType === 3) {
        const text = clean(node.data);
        if (text === "") return;
        const before = out.at(-1);
        // Words cut into pieces by formatting are one line.
        if (before?.words && before.depth === depth)
          before.text = `${before.text} ${text}`;
        else out.push({ depth, text, words: true });
        return;
      }
      if (
        node.nodeType !== 1 ||
        /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|HEAD)$/.test(node.tagName)
      )
        return;
      if (
        node.tagName !== "SLOT" &&
        getComputedStyle(node).display !== "contents" &&
        !shows(node)
      )
        return;
      if (node.getAttribute("aria-hidden") === "true" && !boxes) return;
      if (node.tagName === "TR") {
        const cells = [...node.children];
        if (
          cells.every(
            (cell) =>
              cell.querySelector("a, button, input, select, textarea") === null,
          )
        ) {
          out.push({
            depth,
            text: `row: ${cells.map((cell) => short(clean(visible(cell)), 60)).join(" | ")}`,
          });
          return;
        }
        out.push({ depth, text: "row" });
        for (const cell of cells)
          for (const child of childrenOf(cell)) walk(child, depth + 1);
        return;
      }
      const role = roleOf(node);
      const presses =
        role === undefined &&
        node.tagName !== "LABEL" &&
        getComputedStyle(node).cursor === "pointer" &&
        getComputedStyle(node.parentElement ?? node).cursor !== "pointer";
      if (role === undefined && !presses) {
        // An icon or drawing with a name of its own.
        if (node.tagName === "svg" || node.tagName === "SVG") {
          const name =
            named(node)[0] ?? clean(node.querySelector("title")?.textContent);
          if (name) out.push({ depth, text: `image ${quoted(name)}` });
          return;
        }
        const block = !/^(inline|contents)/.test(
          getComputedStyle(node).display,
        );
        const at = out.length;
        for (const child of childrenOf(node)) walk(child, depth);
        // Words of one block do not run on into the next.
        if (block && out.length > at && out.at(-1).words)
          out.at(-1).words = false;
        return;
      }
      const used = USED.has(role) || presses;
      const own = named(node)[0] ?? "";
      const leaf = used || role === "heading";
      const words = leaf ? clean(visible(node)) : "";
      const name = own || words;
      const extra = [
        ...states(node, role),
        ...(used ? [refOf(node)] : []),
        ...(boxes ? [place(node)] : []),
      ];
      const at = out.length;
      out.push({
        depth,
        text: [
          role ?? "thing",
          ...(name === "" ? [] : [quoted(name)]),
          ...(role === "link" &&
          !node.getAttribute("href").startsWith("javascript:")
            ? [short(node.getAttribute("href"), 80)]
            : []),
          ...(extra.length === 0 ? [] : [`[${extra.join(", ")}]`]),
        ].join(" "),
      });
      if (leaf && !presses) return;
      if (presses && clean(visible(node)).length <= 120) return;
      if (/^(IMG|VIDEO|AUDIO|CANVAS|IFRAME)$/.test(node.tagName)) return;
      for (const child of childrenOf(node)) walk(child, depth + 1);
      // A list item with one line in it is that line.
      const inside = out.length - at - 1;
      if (role === "item" && inside === 1) {
        const [only] = out.splice(at + 1, 1);
        out[at] = { depth, text: `- ${only.text}` };
      } else if (inside === 0 && name === "" && !boxes) out.length = at;
      else if (out.at(-1).words) out.at(-1).words = false;
    };
    walk(from, 0);
    return out.map(({ depth, text }) => `${"  ".repeat(depth)}${text}`);
  };

  const called = (item) =>
    `${roleOf(item) ?? item.tagName.toLowerCase()} ${quoted(names(item)[0] ?? "")}`.replace(
      / ""$/,
      "",
    );

  const floats = (item) => {
    for (let at = item; at; at = at.parentElement)
      if (/fixed|sticky/.test(getComputedStyle(at).position)) return true;
    return false;
  };

  /** What looks broken to a program: a person sees more. */
  const faults = (from) => {
    const said = [];
    const wide = document.scrollingElement;
    const over = wide === null ? 0 : wide.scrollWidth - wide.clientWidth;
    const all = [...from.querySelectorAll("*")].slice(0, 5000).filter(shows);
    if (over > 1) {
      const widest = all
        .filter(
          (item) => item.getBoundingClientRect().right > wide.clientWidth + 1,
        )
        .at(-1);
      said.push(
        `The page is ${over} px wider than its window${widest ? `, at ${called(widest)}` : ""}.`,
      );
    }
    const used = all
      .filter(
        (item) => USED.has(roleOf(item)) && item.getClientRects().length === 1,
      )
      .slice(0, 300)
      .map((item) => ({ item, box: item.getBoundingClientRect() }))
      .filter(({ box }) => box.width > 1 && box.height > 1);
    for (const [at, one] of used.entries())
      for (const two of used.slice(at + 1)) {
        const width =
          Math.min(one.box.right, two.box.right) -
          Math.max(one.box.left, two.box.left);
        const height =
          Math.min(one.box.bottom, two.box.bottom) -
          Math.max(one.box.top, two.box.top);
        if (width < 2 || height < 2) continue;
        const least = Math.min(
          one.box.width * one.box.height,
          two.box.width * two.box.height,
        );
        if (width * height < least * 0.1) continue;
        if (one.item.contains(two.item) || two.item.contains(one.item))
          continue;
        // A control inside another's box is a design: a clear button in a field.
        const within = (small, big) =>
          small.left >= big.left &&
          small.right <= big.right &&
          small.top >= big.top &&
          small.bottom <= big.bottom;
        if (
          /^(field|combobox|textbox|slider)$/.test(roleOf(one.item)) &&
          within(two.box, one.box)
        )
          continue;
        if (
          /^(field|combobox|textbox|slider)$/.test(roleOf(two.item)) &&
          within(one.box, two.box)
        )
          continue;
        if (floats(one.item) !== floats(two.item)) continue;
        said.push(`${called(one.item)} and ${called(two.item)} overlap.`);
      }
    for (const item of all) {
      if (
        item.tagName === "IMG" &&
        item.complete &&
        item.naturalWidth === 0 &&
        item.getAttribute("src")
      )
        said.push(
          `The picture ${short(item.getAttribute("src"), 80)} did not load.`,
        );
      const style = getComputedStyle(item);
      if (
        /hidden|clip/.test(style.overflowX) &&
        style.textOverflow !== "ellipsis" &&
        item.clientWidth > 1 &&
        item.scrollWidth > item.clientWidth + 2 &&
        [...item.childNodes].some(
          (node) => node.nodeType === 3 && clean(node.data) !== "",
        )
      )
        said.push(`The words ${quoted(visible(item))} are cut off.`);
    }
    return [...new Set(said)].slice(0, 12);
  };

  const KINDS = {
    fields: "input, textarea, select, [contenteditable=true]",
    all: "button, a, input, select, textarea, label, summary, video, audio, [role], [tabindex]",
  };

  /** Finds a control by its ref or its words, scrolls to it and says where it is; or names those there are. */
  const find = (areas, wanted, fields, text) => {
    const all = areas
      .flatMap((area) => [
        ...area.querySelectorAll(fields ? KINDS.fields : KINDS.all),
      ])
      .filter((item) => item.checkVisibility());
    const want = clean(wanted).toLowerCase();
    const found =
      byName(want) ??
      all.find((item) =>
        names(item).some((name) => name.toLowerCase() === want),
      ) ??
      all.find((item) =>
        names(item).some((name) => name.toLowerCase().includes(want)),
      );
    if (want === "" || found === undefined || !found.isConnected)
      return {
        there: [...new Set(all.map((item) => names(item)[0]).filter(Boolean))]
          .slice(0, 40)
          .map((name) => name.slice(0, 60)),
      };
    found.scrollIntoView({ block: "center" });
    if (fields && found.tagName === "SELECT") {
      const option = [...found.options].find(
        (item) => item.label.trim().toLowerCase() === text.trim().toLowerCase(),
      );
      if (option === undefined)
        return {
          choices: [...found.options]
            .slice(0, 40)
            .map((item) => item.label.trim()),
        };
      found.value = option.value;
      found.dispatchEvent(new Event("input", { bubbles: true }));
      found.dispatchEvent(new Event("change", { bubbles: true }));
      return { done: true };
    }
    // A frame nobody has pressed in yet may not take the focus by itself, and the browser logs an error when it tries.
    if (
      fields &&
      (window === parent || navigator.userActivation?.hasBeenActive !== false)
    ) {
      found.focus();
      found.select?.();
    }
    // A link that opens a tab of its own opens here instead: there is one page.
    found.closest("a")?.removeAttribute("target");
    const box = found.getBoundingClientRect();
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const top = found.getRootNode().elementFromPoint(at.x, at.y);
    if (
      !fields &&
      top &&
      !found.contains(top) &&
      !top.contains(found) &&
      top.closest("label")?.control !== found
    )
      return { covered: called(top.closest(KINDS.all) ?? top) };
    return fields && found.getRootNode().activeElement !== found
      ? { ...at, unfocused: true }
      : at;
  };

  /** The deepest thing at a point of the window. */
  const at = (x, y) => {
    let item = document.elementFromPoint(x, y);
    for (let inside = item; inside?.shadowRoot; item = inside) {
      inside = inside.shadowRoot.elementFromPoint(x, y);
      if (inside === null || inside === item) break;
    }
    return item ?? undefined;
  };

  /** The outermost things that lie wholly in an area. */
  const inArea = ({ x, y, width, height }) => {
    const fits = [...document.body.querySelectorAll("*")]
      .slice(0, 5000)
      .filter((item) => {
        const box = item.getBoundingClientRect();
        return (
          box.width > 1 &&
          box.height > 1 &&
          box.left >= x - 2 &&
          box.top >= y - 2 &&
          box.right <= x + width + 2 &&
          box.bottom <= y + height + 2 &&
          shows(item)
        );
      });
    const all = new Set(fits);
    return fits.filter((item) => !all.has(item.parentElement)).slice(0, 12);
  };

  const boxOf = (item) => {
    const { x, y, width, height } = item.getBoundingClientRect();
    return { x, y, width, height };
  };

  /** A CSS path to it that finds it alone, the shortest there is. */
  const pathOf = (item) => {
    const root = item.getRootNode();
    const alone = (path) => {
      try {
        return root.querySelectorAll(path).length === 1;
      } catch {
        return false;
      }
    };
    const parts = [];
    for (let here = item; here?.parentElement; here = here.parentElement) {
      const test = here.getAttribute("data-testid");
      const own = here.id
        ? `#${CSS.escape(here.id)}`
        : test
          ? `[data-testid=${JSON.stringify(test)}]`
          : undefined;
      if (own !== undefined && alone([own, ...parts].join(" > ")))
        return [own, ...parts].join(" > ");
      const tag = here.tagName.toLowerCase();
      const same = [...here.parentElement.children].filter(
        (one) => one.tagName === here.tagName,
      );
      parts.unshift(
        same.length === 1
          ? tag
          : `${tag}:nth-of-type(${same.indexOf(here) + 1})`,
      );
      if (alone(parts.join(" > "))) return parts.join(" > ");
    }
    return parts.join(" > ") || item.tagName.toLowerCase();
  };

  const STYLES = [
    "display",
    "position",
    "color",
    "background-color",
    "font",
    "text-align",
    "padding",
    "margin",
    "border",
    "border-radius",
    "gap",
    "overflow",
    "opacity",
  ];
  const DULL = new Set([
    "0px",
    "normal",
    "none",
    "static",
    "visible",
    "1",
    "start",
    "rgba(0, 0, 0, 0)",
    "block",
    "inline",
  ]);

  /** What a person points at, for an agent to find it in the code. */
  const describe = (item) => {
    const style = getComputedStyle(item);
    const { width, height } = item.getBoundingClientRect();
    const tag = item.cloneNode(false).outerHTML.replace(/<\/[^>]*>$/, "");
    const parents = [];
    for (
      let up = item.parentElement;
      up && parents.length < 4;
      up = up.parentElement
    )
      if (roleOf(up) !== undefined || up.id) parents.push(called(up));
    return {
      label: `${called(item)}`,
      box: boxOf(item),
      path: pathOf(item),
      lines: [
        `Element: ${short(clean(tag), 300)}`,
        `Path: ${pathOf(item)}`,
        ...(clean(visible(item)) === ""
          ? []
          : [`Words: ${quoted(visible(item))}`]),
        `Size: ${Math.round(width)}×${Math.round(height)}, in a window ${innerWidth} wide`,
        `Style: ${STYLES.map((name) => [name, style.getPropertyValue(name)])
          .filter(
            ([, value]) =>
              value !== "" && !DULL.has(value) && !/^0px none/.test(value),
          )
          .map(([name, value]) => `${name}: ${value}`)
          .join("; ")}`,
        ...(parents.length === 0 ? [] : [`Inside: ${parents.join(", in ")}`]),
      ],
    };
  };

  /** What changed since a press, to say how quick the page is: when the press came, and the first and last change. */
  let watched;
  const watch = () => {
    watched?.end();
    const seen = { pressed: undefined, first: undefined, last: undefined };
    const press = (event) => {
      seen.pressed ??= event.timeStamp;
    };
    const observer = new MutationObserver(() => {
      if (seen.pressed === undefined) return;
      seen.last = performance.now();
      seen.first ??= seen.last;
    });
    observer.observe(document, {
      attributes: true,
      characterData: true,
      childList: true,
      subtree: true,
    });
    const events = ["pointerdown", "keydown"];
    for (const name of events) addEventListener(name, press, true);
    watched = {
      seen,
      end: () => {
        observer.disconnect();
        for (const name of events) removeEventListener(name, press, true);
      },
    };
  };
  /** In milliseconds after the press, and how long ago that was; undefined when none came. */
  const changed = () => {
    const { pressed, first, last } = watched?.seen ?? {};
    if (pressed === undefined) return undefined;
    return {
      ago: performance.now() - pressed,
      ...(first === undefined
        ? {}
        : { first: first - pressed, last: last - pressed }),
    };
  };

  globalThis.workstationPage = {
    watch,
    changed,
    at,
    inArea,
    boxOf,
    called,
    describe,
    find,
    /** The lines of the page or a part of it, and what looks broken. */
    view: (from, options) => ({
      lines: lines(from, options),
      faults: faults(from),
    }),
    part: (which) => {
      if (which === undefined) return document.body;
      const known = byName(which);
      if (known) return known;
      try {
        return document.querySelector(which) ?? undefined;
      } catch {
        return undefined;
      }
    },
  };
})();
