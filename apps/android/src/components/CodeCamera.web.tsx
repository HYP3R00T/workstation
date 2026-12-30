// The app as a page, which is only for trying it on a computer, has no camera.
import { View, type ViewProps } from "react-native";

export const CodeCamera = ({
  style,
}: ViewProps & { onCode: unknown; onProblem: unknown }) => (
  <View style={style} />
);
