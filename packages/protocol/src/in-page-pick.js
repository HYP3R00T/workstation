// Lets the person point at things inside a frame the app cannot look into: a studio's screen or a widget. It outlines
// what the pointer is on, marks a box when they drag, and says what they picked; nothing they press then reaches the
// page itself. It needs in-page.js beside it.
(() => {
  const DRAG = 6;
  let stop;

  /** The names of the React components it is drawn by, nearest first. */
  const components = (item) => {
    const key = Object.keys(item).find((one) =>
      one.startsWith("__reactFiber$"),
    );
    const names = [];
    for (
      let up = key && item[key].return;
      up && names.length < 4;
      up = up.return
    ) {
      const { type } = up;
      const name =
        typeof type === "function"
          ? (type.displayName ?? type.name)
          : undefined;
      if (name) names.push(name);
    }
    return names.length === 0 ? [] : [`Component: ${names.join(", in ")}`];
  };

  const start = (picked) => {
    const host = document.createElement("div");
    host.style.cssText =
      "all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none";
    const inside = host.attachShadow({ mode: "closed" });
    inside.innerHTML = `<style>
      i{position:fixed;display:none;border-radius:2px;outline:2px solid var(--primary,#2563eb);background:color-mix(in srgb,var(--primary,#2563eb) 10%,transparent)}
      b{position:absolute;left:0;top:100%;margin-top:3px;max-width:15rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;border-radius:3px;padding:1px 4px;font:11px/1.4 system-ui,sans-serif;background:var(--primary,#2563eb);color:var(--primary-foreground,#fff)}
      b.over{top:auto;bottom:100%;margin:0 0 3px}b:empty{display:none}</style><i><b></b></i>`;
    const [mark] = inside.querySelectorAll("i");
    const name = mark.firstChild;
    document.documentElement.append(host);
    const cursor = document.createElement("style");
    cursor.textContent = "*{cursor:crosshair!important}";
    document.head.append(cursor);

    const show = (box, words) => {
      Object.assign(mark.style, {
        display: "block",
        left: `${box.x}px`,
        top: `${box.y}px`,
        width: `${box.width}px`,
        height: `${box.height}px`,
      });
      name.textContent = words;
      name.className = box.y + box.height + 20 > innerHeight ? "over" : "";
    };
    let from;
    const between = ({ clientX: x, clientY: y }) => ({
      x: Math.min(x, from.x),
      y: Math.min(y, from.y),
      width: Math.abs(x - from.x),
      height: Math.abs(y - from.y),
    });
    const drags = (box) => Math.max(box.width, box.height) > DRAG;
    const page = globalThis.workstationPage;

    const on = {
      pointerdown: (event) => {
        from = { x: event.clientX, y: event.clientY };
      },
      pointermove: (event) => {
        if (from !== undefined && drags(between(event)))
          return show(between(event), "");
        const item = page.at(event.clientX, event.clientY);
        if (item !== undefined) show(page.boxOf(item), page.called(item));
      },
      pointerup: (event) => {
        if (from === undefined) return;
        const box = between(event);
        from = undefined;
        if (drags(box)) {
          const all = page.inArea(box).map(page.describe);
          const size = `${Math.round(box.width)}×${Math.round(box.height)}`;
          return picked({
            label: `area ${size}`,
            box,
            detail: [
              `An area ${size}, with:`,
              ...all.map(({ label, path }) => `- ${label}, ${path}`),
            ].join("\n"),
          });
        }
        const item = page.at(event.clientX, event.clientY);
        if (item === undefined) return;
        const { label, box: its, lines } = page.describe(item);
        picked({
          label,
          box: its,
          detail: [...lines, ...components(item)].join("\n"),
        });
      },
      pointerleave: () => {
        mark.style.display = "none";
      },
      keydown: (event) => {
        if (event.key === "Escape") picked(undefined);
      },
      click: () => {},
      dblclick: () => {},
      mousedown: () => {},
      mouseup: () => {},
      contextmenu: () => {},
    };
    const heard = (event) => {
      if (event.type === "keydown" && event.key !== "Escape") return;
      // The frame's edge is the document's own; what leaves an element inside is not.
      if (event.type === "pointerleave" && event.target !== document) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      on[event.type](event);
    };
    for (const type of Object.keys(on)) addEventListener(type, heard, true);
    return () => {
      for (const type of Object.keys(on))
        removeEventListener(type, heard, true);
      host.remove();
      cursor.remove();
    };
  };

  /** Starts it with who is told of each thing picked (nothing when they pressed Escape), or ends it. */
  globalThis.workstationPick = (picked) => {
    stop?.();
    stop = picked && start(picked);
  };
})();
