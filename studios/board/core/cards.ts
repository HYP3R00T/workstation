// The board, as plain functions over the studio's database. What stands in the last column counts as done.
import type { StudioContext } from "@workstation/studio-api";

export type Column = { id: number; title: string };
export type Card = {
  id: number;
  column: number;
  title: string;
  /** Markdown. */
  notes: string;
  /** A day, "2026-12-23", or a moment, "2026-12-23T09:30". */
  start?: string;
  /** The last day, or the moment it ends. */
  end?: string;
};
export type Board = {
  columns: readonly Column[];
  cards: readonly Card[];
};
/** What can be set; an empty `start` takes the date away. */
export type Changes = {
  title?: string | undefined;
  notes?: string | undefined;
  start?: string | undefined;
  end?: string | undefined;
  /** A column's title or id. */
  column?: string | number | undefined;
  /** Its place in the column, 0 at the top. */
  index?: number | undefined;
};
type Database = Pick<StudioContext["db"], "all" | "get" | "run">;

/** Each runs once, in order. Never change one that has run; add another. */
export const TABLES = [
  "CREATE TABLE columns(id INTEGER PRIMARY KEY, title TEXT NOT NULL, place INTEGER NOT NULL)",
  "CREATE TABLE cards(id INTEGER PRIMARY KEY, column_id INTEGER NOT NULL REFERENCES columns(id), place INTEGER NOT NULL, title TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '', start TEXT, \"end\" TEXT)",
  "INSERT INTO columns(title, place) VALUES ('To do', 0), ('Doing', 1), ('Done', 2)",
];

export const listColumns = (db: Database): Column[] =>
  db.all("SELECT id, title FROM columns ORDER BY place");

export const listCards = (db: Database): Card[] =>
  db
    .all<Omit<Card, "start" | "end"> & Record<"start" | "end", string | null>>(
      'SELECT id, column_id AS "column", title, notes, start, "end" FROM cards ORDER BY column_id, place',
    )
    .map(({ start, end, ...card }) => ({
      ...card,
      ...(start === null ? {} : { start }),
      ...(end === null ? {} : { end }),
    }));

export const readBoard = (db: Database): Board => ({
  columns: listColumns(db),
  cards: listCards(db),
});

/** The cards with one of them at another place: `index` is among the others of its column. */
export function arranged(
  cards: readonly Card[],
  id: number,
  column: number,
  index = Number.POSITIVE_INFINITY,
): Card[] {
  const card = cards.find((item) => item.id === id);
  if (card === undefined) return [...cards];
  const others = cards.filter((item) => item.id !== id);
  const there = others.filter((item) => item.column === column);
  return [
    ...others.filter((item) => item.column !== column),
    ...there.toSpliced(Math.max(0, index), 0, { ...card, column }),
  ];
}

const wordsOf = (title: string | undefined, what: string): string => {
  const words = (title ?? "").trim();
  if (words === "") throw new Error(`Give the ${what} a title.`);
  return words;
};

function columnOf(db: Database, wanted: string | number): Column {
  const columns = listColumns(db);
  const name = String(wanted).trim().toLowerCase();
  const found =
    columns.find(({ title }) => title.toLowerCase() === name) ??
    columns.find(({ id }) => String(id) === name);
  if (found === undefined)
    throw new Error(
      `There is no column ${wanted}. There are: ${columns.map(({ title }) => title).join(", ")}.`,
    );
  return found;
}

function cardOf(db: Database, id: number): Card {
  const card = listCards(db).find((item) => item.id === id);
  if (card === undefined) throw new Error(`There is no card ${id}.`);
  return card;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MOMENT = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):[0-5]\d$/;

function checkedTime(text: string): string {
  const day = DAY.test(text) ? text : MOMENT.exec(text)?.[1];
  const date = new Date(`${day}T00:00:00Z`);
  if (
    day === undefined ||
    Number.isNaN(date.getTime()) ||
    !date.toISOString().startsWith(day)
  )
    throw new Error(
      `"${text}" is no day such as 2026-12-23 and no time such as 2026-12-23T09:30.`,
    );
  return text;
}

/** A card's date as it is kept. */
export function checkedSpan(
  start: string | undefined,
  end: string | undefined,
): Pick<Card, "start" | "end"> {
  if (!start) {
    if (end) throw new Error("It cannot end without a start.");
    return {};
  }
  checkedTime(start);
  if (!end || end === start) return { start };
  checkedTime(end);
  if (DAY.test(start) !== DAY.test(end))
    throw new Error("Give both a time, or neither.");
  if (end < start) throw new Error("It ends before it starts.");
  return { start, end };
}

/** The date that days and times typed one by one make; a time to end at without one to start at is left out. */
export function spanOf(
  day: string,
  time: string,
  lastDay: string,
  endTime: string,
): { start: string; end: string } {
  if (day === "") return { start: "", end: "" };
  const last = lastDay < day ? day : lastDay;
  if (time === "") return { start: day, end: last === day ? "" : last };
  const start = `${day}T${time}`;
  const end = endTime === "" ? "" : `${last}T${endTime}`;
  return { start, end: end > start ? end : "" };
}

function place(db: Database, id: number, column: number, index?: number): void {
  arranged(listCards(db), id, column, index)
    .filter((card) => card.column === column)
    .forEach((card, at) => {
      db.run(
        "UPDATE cards SET column_id = ?, place = ? WHERE id = ?",
        column,
        at,
        card.id,
      );
    });
}

/** Adds a card, at the end of the first column unless told otherwise. */
export function addCard(db: Database, changes: Changes): Card {
  const title = wordsOf(changes.title, "card");
  const [first] = listColumns(db);
  const column =
    changes.column === undefined ? first : columnOf(db, changes.column);
  if (column === undefined) throw new Error("Add a column first.");
  const { start, end } = checkedSpan(changes.start, changes.end);
  const { id } = db.run(
    'INSERT INTO cards(column_id, place, title, notes, start, "end") VALUES (?, 0, ?, ?, ?, ?)',
    ...[column.id, title, changes.notes ?? "", start ?? null, end ?? null],
  );
  place(db, id, column.id, changes.index);
  return cardOf(db, id);
}

export function changeCard(db: Database, id: number, changes: Changes): Card {
  const card = cardOf(db, id);
  const title =
    changes.title === undefined ? card.title : wordsOf(changes.title, "card");
  // Another start without an end: the old end belonged to the old start.
  const { start, end } =
    changes.start === undefined && changes.end === undefined
      ? card
      : checkedSpan(changes.start ?? card.start, changes.end);
  db.run(
    'UPDATE cards SET title = ?, notes = ?, start = ?, "end" = ? WHERE id = ?',
    ...[title, changes.notes ?? card.notes, start ?? null, end ?? null, id],
  );
  if (changes.column !== undefined || changes.index !== undefined)
    place(
      db,
      id,
      changes.column === undefined
        ? card.column
        : columnOf(db, changes.column).id,
      changes.index,
    );
  return cardOf(db, id);
}

export function removeCard(db: Database, id: number): Card {
  const card = cardOf(db, id);
  db.run("DELETE FROM cards WHERE id = ?", id);
  return card;
}

/** Adds a column, or with an id renames it, moves it or takes it away once it is empty. */
export function setColumn(
  db: Database,
  wanted: { id?: number; title?: string; index?: number; remove?: boolean },
): void {
  let { id } = wanted;
  if (id === undefined) {
    const title = wordsOf(wanted.title, "column");
    const { length } = listColumns(db);
    ({ id } = db.run(
      "INSERT INTO columns(title, place) VALUES (?, ?)",
      title,
      length,
    ));
  } else {
    const column = columnOf(db, id);
    if (wanted.remove === true) {
      if (listCards(db).some((card) => card.column === id))
        throw new Error(`Move the cards out of ${column.title} first.`);
      db.run("DELETE FROM columns WHERE id = ?", id);
      return;
    }
    if (wanted.title !== undefined)
      db.run(
        "UPDATE columns SET title = ? WHERE id = ?",
        wordsOf(wanted.title, "column"),
        id,
      );
  }
  if (wanted.index === undefined) return;
  const all = listColumns(db);
  const moved = all.filter((column) => column.id === id);
  all
    .filter((column) => column.id !== id)
    .toSpliced(Math.max(0, wanted.index), 0, ...moved)
    .forEach((column, at) => {
      db.run("UPDATE columns SET place = ? WHERE id = ?", at, column.id);
    });
}

/** Whether a card has a date between two days, both counted. */
export const isWithin = (
  card: Card,
  from: string | undefined,
  to: string | undefined,
): boolean =>
  card.start !== undefined &&
  (from === undefined || (card.end ?? card.start).slice(0, 10) >= from) &&
  (to === undefined || card.start.slice(0, 10) <= to);

/** The cards with a date that are not done, the soonest first. */
export const upcoming = ({ columns, cards }: Board): Card[] =>
  cards
    .filter(
      (card) =>
        card.start !== undefined &&
        (columns.length < 2 || card.column !== columns.at(-1)?.id),
    )
    .sort((a, b) => (a.start ?? "").localeCompare(b.start ?? ""));

/** The cards as an agent or another studio reads them. */
export function described(
  { columns, cards }: Board,
  { from, to }: { from?: string | undefined; to?: string | undefined } = {},
) {
  const titles = new Map(columns.map(({ id, title }) => [id, title]));
  return cards
    .filter(
      (card) =>
        (from === undefined && to === undefined) || isWithin(card, from, to),
    )
    .map(({ column, ...card }) => ({
      ...card,
      column: titles.get(column) ?? "",
      done: columns.length > 1 && column === columns.at(-1)?.id,
    }));
}
