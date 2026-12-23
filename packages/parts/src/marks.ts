// The editor's buttons as edits of a text: a mark around what is selected, or at the start of its lines, taken away
// again when it is already there.
export type Edit = {
  change: { from: number; to: number; insert: string };
  select: { from: number; to: number };
};

export const around =
  (open: string, close: string = open) =>
  (text: string, from: number, to: number): Edit => {
    const before = text.slice(from - open.length, from);
    if (before === open && text.slice(to, to + close.length) === close)
      return {
        change: {
          from: from - open.length,
          to: to + close.length,
          insert: text.slice(from, to),
        },
        select: { from: from - open.length, to: to - open.length },
      };
    return {
      change: { from, to, insert: `${open}${text.slice(from, to)}${close}` },
      select: { from: from + open.length, to: to + open.length },
    };
  };

export const startOfLines =
  (mark: string) =>
  (text: string, from: number, to: number): Edit => {
    const start = text.lastIndexOf("\n", from - 1) + 1;
    const next = text.indexOf("\n", to);
    const end = next === -1 ? text.length : next;
    const lines = text.slice(start, end).split("\n");
    const off = lines.every((line) => line.startsWith(mark));
    // One kind of start takes the place of another.
    const insert = lines
      .map((line) =>
        off
          ? line.slice(mark.length)
          : mark + line.replace(/^(#{1,6} |- \[[ x]\] |[-*] |> )/, ""),
      )
      .join("\n");
    const at = start + insert.length;
    return {
      change: { from: start, to: end, insert },
      select: from === to ? { from: at, to: at } : { from: start, to: at },
    };
  };
