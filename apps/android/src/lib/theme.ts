// Android's own Material 3 colours.
import { MD3DarkTheme, MD3LightTheme } from "react-native-paper";

export const dark = {
  ...MD3DarkTheme,
  colors: {
    ...MD3DarkTheme.colors,
    background: "#141218",
    surface: "#141218",
    surfaceVariant: "#49454f",
    elevation: {
      ...MD3DarkTheme.colors.elevation,
      level1: "#1d1b20",
      level2: "#211f26",
      level3: "#2b2930",
      level4: "#2b2930",
      level5: "#36343b",
    },
    onSurface: "#e6e0e9",
    onSurfaceVariant: "#cac4d0",
    outlineVariant: "#49454f",
  },
};

export const light: typeof dark = {
  ...MD3LightTheme,
  colors: {
    ...MD3LightTheme.colors,
    background: "#fef7ff",
    surface: "#fef7ff",
    surfaceVariant: "#e7e0ec",
    elevation: {
      ...MD3LightTheme.colors.elevation,
      level1: "#f7f2fa",
      level2: "#f3edf7",
      level3: "#ece6f0",
      level4: "#ece6f0",
      level5: "#e6e0e9",
    },
    onSurface: "#1d1b20",
    onSurfaceVariant: "#49454f",
    outlineVariant: "#cac4d0",
  },
  // Only its colours differ.
} as unknown as typeof dark;
