import type { ExpoConfig } from "expo/config";
import { version } from "./package.json";

/**
 * A number for each version that only goes up, as Android asks: 0.2.0-dev.15 is 200015. A stable version ends in 999, so
 * that it comes after the dev versions that led to it.
 */
function codeOf(name: string): number {
  const [, major, minor, patch, dev = 999] =
    /^(\d+)\.(\d+)\.(\d+)(?:-dev\.(\d+))?/.exec(name) ?? [];
  return (
    Number(major) * 10_000_000 +
    Number(minor) * 100_000 +
    Number(patch) * 1000 +
    Number(dev)
  );
}

const config: ExpoConfig = {
  name: "Workstation",
  slug: "workstation",
  version,
  scheme: "workstation",
  platforms: ["android", "web"],
  orientation: "default",
  userInterfaceStyle: "automatic",
  icon: "./assets/icon.png",
  android: {
    versionCode: codeOf(version),
    package: "io.github.hyp3r00t.workstation",
    adaptiveIcon: {
      foregroundImage: "./assets/icon-front.png",
      backgroundColor: "#141218",
    },
    // It keeps nothing a new phone could use: the sign-in is for this phone alone.
    allowBackup: false,
    permissions: ["android.permission.INTERNET"],
    blockedPermissions: [
      "android.permission.SYSTEM_ALERT_WINDOW",
      "android.permission.READ_EXTERNAL_STORAGE",
      "android.permission.WRITE_EXTERNAL_STORAGE",
      "android.permission.VIBRATE",
    ],
  },
  web: { output: "single" },
  plugins: [
    "expo-router",
    "expo-secure-store",
    [
      "expo-build-properties",
      {
        android: {
          // Only the copy that is tried in an emulator talks to a Core beside it without encryption (src/lib/address.ts).
          usesCleartextTraffic: process.env.WORKSTATION_TRY === "1",
        },
      },
    ],
  ],
  experiments: { reactCompiler: false },
};

export default config;
