// A project's conversations besides its Lead.
import { router, useLocalSearchParams } from "expo-router";
import { FlatList, StyleSheet, View } from "react-native";
import { Appbar, Text } from "react-native-paper";
import { Badge } from "@/components/Badge";
import { LineState } from "@/components/LineState";
import { TalkRow } from "@/components/TalkRow";
import { workspace } from "@/lib/line";
import { stateOf, talksIn } from "@/lib/places";
import { useNow } from "@/lib/use-now";

export default function ProjectTalks() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const all = workspace.use();
  const now = useNow(30_000);
  const project = all?.projects.find((item) => item.id === id);
  return (
    <View style={styles.page}>
      <Appbar.Header>
        <Appbar.BackAction onPress={() => router.back()} />
        <Appbar.Content title={project?.name ?? "Project"} />
      </Appbar.Header>
      <LineState />
      <FlatList
        data={all === undefined ? [] : talksIn(all, id)}
        keyExtractor={(item) => String(item.id)}
        ListEmptyComponent={
          <Text style={styles.none}>Only the Lead has worked here so far.</Text>
        }
        renderItem={({ item }) => (
          <TalkRow
            picture={<Badge />}
            name={item.title}
            line={item.lastAnswer?.text}
            state={stateOf(item)}
            at={item.updatedAt}
            now={now}
            onPress={() =>
              router.push({ pathname: "/chat/[id]", params: { id: item.id } })
            }
          />
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  none: { padding: 16 },
});
