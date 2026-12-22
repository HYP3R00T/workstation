// The list, as plain functions over plain data.

export type Item = { id: number; text: string; done: boolean };

export function addItem(items: readonly Item[], text: string): Item[] {
  const words = text.trim();
  if (words === "") throw new Error("Write something first.");
  const id = Math.max(0, ...items.map((item) => item.id)) + 1;
  return [...items, { id, text: words, done: false }];
}

export function setDone(
  items: readonly Item[],
  id: number,
  done: boolean,
): Item[] {
  if (!items.some((item) => item.id === id))
    throw new Error(`There is no item ${id}.`);
  return items.map((item) => (item.id === id ? { ...item, done } : item));
}
