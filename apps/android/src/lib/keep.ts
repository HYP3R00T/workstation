// What stays on the phone: encrypted, with a key only this app has.
import * as SecureStore from "expo-secure-store";

export const keep = {
  get: (name: string): string | null => SecureStore.getItem(name),
  set: (name: string, value: string): void => SecureStore.setItem(name, value),
  drop: (name: string): Promise<void> => SecureStore.deleteItemAsync(name),
};
