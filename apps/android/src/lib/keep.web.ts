// The app as a page, which is only for trying it on a computer.
export const keep = {
  get: (name: string): string | null => localStorage.getItem(name),
  set: (name: string, value: string): void => localStorage.setItem(name, value),
  drop: async (name: string): Promise<void> => localStorage.removeItem(name),
};
