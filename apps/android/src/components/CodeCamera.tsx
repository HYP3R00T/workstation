// What the camera sees, and the QR codes in it (modules/computer, CodeCamera.kt).
import { requireNativeView } from "expo";
import type { ViewProps } from "react-native";

type Told<T> = (event: { nativeEvent: T }) => void;

export const CodeCamera = requireNativeView<
  ViewProps & {
    /** What a code says. The same one is told once. */
    onCode: Told<{ text: string }>;
    /** Why there is no picture; without a text when there is one again. */
    onProblem: Told<{ text?: string }>;
  }
>("Computer");
