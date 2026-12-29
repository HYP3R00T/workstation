import { Tabs } from "expo-router";
import { BottomNavigation, Icon, useTheme } from "react-native-paper";

const ICONS: Record<string, [on: string, off: string]> = {
  index: ["home", "home-outline"],
  studios: ["view-grid", "view-grid-outline"],
};

export default function TabLayout() {
  const { colors } = useTheme();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: colors.background },
      }}
      tabBar={({ state, descriptors, emitter, navigateToTab, insets }) => (
        <BottomNavigation.Bar
          navigationState={state}
          safeAreaInsets={insets}
          getLabelText={({ route }) => descriptors[route.key]?.options.title}
          renderIcon={({ route, focused, color }) => (
            <Icon
              size={24}
              source={ICONS[route.name]?.[focused ? 0 : 1] ?? "circle"}
              color={color}
            />
          )}
          onTabPress={({ route, preventDefault }) => {
            const event = emitter.emit({
              type: "tabPress",
              target: route.key,
              canPreventDefault: true,
            });
            if (event.defaultPrevented) preventDefault();
            else navigateToTab(route.key);
          }}
        />
      )}
    >
      <Tabs.Screen name="index" options={{ title: "Home" }} />
      <Tabs.Screen name="studios" options={{ title: "Studios" }} />
    </Tabs>
  );
}
