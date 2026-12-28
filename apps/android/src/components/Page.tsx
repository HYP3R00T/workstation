// A page of Core's inside the app, signed in by the cookie the app has.
import * as Linking from "expo-linking";
import { StyleSheet } from "react-native";
import { WebView } from "react-native-webview";

export function Page({
  origin,
  path,
  before,
}: {
  origin: string;
  path: string;
  /** A script that runs before the page's own. */
  before: string;
}) {
  return (
    <WebView
      source={{ uri: origin + path }}
      style={styles.page}
      injectedJavaScriptBeforeContentLoaded={before}
      originWhitelist={[origin]}
      setSupportMultipleWindows={false}
      allowFileAccess={false}
      // Links to elsewhere open in the browser, and never in here.
      onShouldStartLoadWithRequest={({ url }) => {
        if (url.startsWith(`${origin}/`) || url === "about:blank") return true;
        if (/^https?:/i.test(url)) void Linking.openURL(url);
        return false;
      }}
    />
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: "transparent" },
});
