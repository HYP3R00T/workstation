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

/**
 * Workstation Dev, for developing on a phone: an app of its own beside the released one, with data and sign-ins of its
 * own. The QR code of Workstation Dev has its scheme, and the released app keeps the links of the website.
 */
const dev = process.env.WORKSTATION_DEV === "1";

const config: ExpoConfig = {
  name: dev ? "Workstation Dev" : "Workstation",
  slug: "workstation",
  version,
  scheme: dev ? "workstation-dev" : "workstation",
  platforms: ["android", "web"],
  orientation: "default",
  userInterfaceStyle: "automatic",
  icon: "./assets/icon.png",
  android: {
    versionCode: codeOf(version),
    package: `io.github.hyp3r00t.workstation${dev ? ".dev" : ""}`,
    adaptiveIcon: {
      foregroundImage: "./assets/icon-front.png",
      backgroundColor: "#141218",
    },
    // It keeps nothing a new phone could use: the sign-in is for this phone alone.
    allowBackup: false,
    // The camera is for the QR code alone, and asked for when the person wants to scan (src/components/Scan.tsx).
    permissions: ["android.permission.INTERNET", "android.permission.CAMERA"],
    blockedPermissions: [
      "android.permission.SYSTEM_ALERT_WINDOW",
      "android.permission.READ_EXTERNAL_STORAGE",
      "android.permission.WRITE_EXTERNAL_STORAGE",
      "android.permission.VIBRATE",
      "android.permission.RECORD_AUDIO",
    ],
    // The link in the QR code. Android believes the website about it: website/public/.well-known/assetlinks.json.
    intentFilters: dev
      ? []
      : [
          {
            action: "VIEW",
            autoVerify: true,
            category: ["BROWSABLE", "DEFAULT"],
            data: ["/connect", "/connect/"].map((path) => ({
              scheme: "https",
              host: "workstation.hyperoot.dev",
              path,
            })),
          },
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
