// The conversations without a project, as Home lists them.
import { StyleSheet } from "react-native";
import { Text, useTheme } from "react-native-paper";
import { Badge } from "@/components/Badge";
import { TalkRow } from "@/components/TalkRow";
import { workspace } from "@/lib/line";
import { openChat } from "@/lib/open";
import { stateOf, talksIn } from "@/lib/places";

/** How many conversations without a project Home lists. */
const MOST = 5;

/** The newest conversations outside every project. */
export function LooseTalks({ now }: { now: number }) {
  const all = workspace.use();
  const { colors } = useTheme();
  const talks = all === undefined ? [] : talksIn(all, undefined).slice(0, MOST);
  if (talks.length === 0) return null;
  return (
    <>
      <Text
        variant="titleSmall"
        style={[styles.section, { color: colors.onSurfaceVariant }]}
      >
        No project
      </Text>
      {talks.map((item) => (
        <TalkRow
          key={item.id}
          picture={<Badge />}
          name={item.title}
          line={item.lastAnswer?.text}
          state={stateOf(item)}
          at={item.updatedAt}
          now={now}
          onPress={() => openChat(item.id)}
        />
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  section: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 4 },
});
