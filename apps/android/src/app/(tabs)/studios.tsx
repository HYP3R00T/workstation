import { router } from "expo-router";
import { ScrollView, StyleSheet, View } from "react-native";
import { ActivityIndicator, Appbar, List, Text } from "react-native-paper";
import { LineState } from "@/components/LineState";
import { studios } from "@/lib/line";

export default function Studios() {
  const list = studios.use()?.filter((item) => item.enabled && item.hasWeb);
  return (
    <View style={styles.page}>
      <Appbar.Header>
        <Appbar.Content title="Studios" titleStyle={styles.title} />
      </Appbar.Header>
      <LineState />
      {list === undefined ? (
        <ActivityIndicator style={styles.loading} />
      ) : (
        <ScrollView>
          {list.length === 0 ? (
            <Text style={styles.none}>
              No studio is switched on. You do that on your computer.
            </Text>
          ) : null}
          {list.map(({ id, name, description, error }) => (
            <List.Item
              key={id}
              title={name}
              description={error === undefined ? description : "Not running"}
              left={(props) => (
                <List.Icon {...props} icon="view-grid-outline" />
              )}
              onPress={() =>
                router.push({ pathname: "/studio/[id]", params: { id } })
              }
            />
          ))}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  title: { fontSize: 24 },
  loading: { marginTop: 64 },
  none: { padding: 16 },
});
