// A sheet from the bottom of the screen, over what is there.
import type { ReactNode } from "react";
import { Modal, Pressable, StyleSheet, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useTheme } from "react-native-paper";
import Animated, { FadeIn, SlideInDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export function Sheet({
  open,
  onClose,
  children,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  const { bottom, top } = useSafeAreaInsets();
  return (
    <Modal
      visible={open}
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <Animated.View entering={FadeIn.duration(150)} style={styles.scrim}>
        <Pressable
          accessibilityLabel="Close"
          style={StyleSheet.absoluteFill}
          onPress={onClose}
        />
      </Animated.View>
      <KeyboardAvoidingView
        behavior="padding"
        pointerEvents="box-none"
        style={[styles.place, { paddingTop: top + 48 }]}
      >
        <Animated.View
          entering={SlideInDown.duration(250)}
          style={[
            styles.sheet,
            {
              backgroundColor: colors.elevation.level1,
              paddingBottom: bottom + 16,
            },
          ]}
        >
          <View
            style={[
              styles.handle,
              { backgroundColor: colors.onSurfaceVariant },
            ]}
          />
          {children}
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: "#00000066" },
  place: { flex: 1, justifyContent: "flex-end", alignItems: "center" },
  sheet: {
    width: "100%",
    maxWidth: 640,
    flexShrink: 1,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
  },
  handle: {
    width: 32,
    height: 4,
    borderRadius: 2,
    opacity: 0.4,
    alignSelf: "center",
    marginVertical: 16,
  },
});
