// Athena's face: two eyes that blink now and then.
import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";

export function Face({ size = 40 }: { size?: number }) {
  const open = useSharedValue(1);
  const still = useReducedMotion();
  useEffect(() => {
    if (still) return;
    open.value = withRepeat(
      withDelay(
        4200,
        withSequence(
          withTiming(0.1, { duration: 80 }),
          withTiming(1, { duration: 120 }),
        ),
      ),
      -1,
    );
  }, [open, still]);
  const eye = useAnimatedStyle(() => ({
    transform: [{ scaleY: open.value }],
  }));
  const shape = {
    width: size * 0.11,
    height: size * 0.24,
    borderRadius: size,
  };
  return (
    <View
      style={[
        styles.face,
        { width: size, height: size, borderRadius: size, gap: size * 0.16 },
      ]}
    >
      <Animated.View style={[styles.eye, shape, eye]} />
      <Animated.View style={[styles.eye, shape, eye]} />
    </View>
  );
}

const styles = StyleSheet.create({
  face: {
    backgroundColor: "#a5cdfb",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  eye: { backgroundColor: "#14283d" },
});
