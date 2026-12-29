// An answer's Markdown as native text.
import * as Linking from "expo-linking";
import { lexer, type Token, type Tokens } from "marked";
import { Fragment, memo, type ReactNode, useMemo } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { Text, useTheme } from "react-native-paper";

/** Links the phone may open. An answer can name anything. */
const OPENS = /^(https?:|mailto:)/i;

const readable = (text: string) =>
  text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");

function Inline({ tokens }: { tokens: readonly Token[] | undefined }) {
  const { colors } = useTheme();
  return (tokens ?? []).map((token, index): ReactNode => {
    const key = `${index}${token.type}`;
    const inner = "tokens" in token && token.tokens !== undefined && (
      <Inline tokens={token.tokens} />
    );
    switch (token.type) {
      case "strong":
        return (
          <Text key={key} style={styles.bold}>
            {inner}
          </Text>
        );
      case "em":
        return (
          <Text key={key} style={styles.italic}>
            {inner}
          </Text>
        );
      case "del":
        return (
          <Text key={key} style={styles.struck}>
            {inner}
          </Text>
        );
      case "codespan":
        return (
          <Text
            key={key}
            style={[styles.code, { backgroundColor: colors.elevation.level5 }]}
          >
            {readable(token.text)}
          </Text>
        );
      case "link":
        return OPENS.test(token.href) ? (
          <Text
            key={key}
            accessibilityRole="link"
            style={[styles.link, { color: colors.primary }]}
            onPress={() => void Linking.openURL(token.href)}
          >
            {inner}
          </Text>
        ) : (
          <Text key={key} style={styles.bold}>
            {inner}
          </Text>
        );
      case "image":
        return <Fragment key={key}>{token.text}</Fragment>;
      case "br":
        return <Fragment key={key}>{"\n"}</Fragment>;
      case "checkbox":
        return <Fragment key={key}>{token.checked ? "☑ " : "☐ "}</Fragment>;
      default:
        return (
          <Fragment key={key}>
            {inner || readable("text" in token ? token.text : token.raw)}
          </Fragment>
        );
    }
  });
}

function Table({ table }: { table: Tokens.Table }) {
  const { colors } = useTheme();
  const rows = [table.header, ...table.rows];
  return (
    <ScrollView horizontal>
      <View style={[styles.table, { borderColor: colors.outlineVariant }]}>
        {table.header.map((_, column) => (
          <View
            // biome-ignore lint/suspicious/noArrayIndexKey: columns never move
            key={column}
            style={styles.column}
          >
            {rows.map((row, index) => (
              <View
                // biome-ignore lint/suspicious/noArrayIndexKey: rows never move
                key={index}
                style={[
                  styles.cell,
                  { borderColor: colors.outlineVariant },
                  index > 0 && styles.below,
                ]}
              >
                <Text
                  numberOfLines={1}
                  style={index === 0 ? styles.bold : undefined}
                >
                  <Inline tokens={row[column]?.tokens} />
                </Text>
              </View>
            ))}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

function Block({ token }: { token: Token }) {
  const { colors } = useTheme();
  switch (token.type) {
    case "space":
    case "def":
      return null;
    case "heading":
      return (
        <Text
          variant={token.depth < 3 ? "titleLarge" : "titleMedium"}
          accessibilityRole="header"
        >
          <Inline tokens={token.tokens} />
        </Text>
      );
    case "code":
      return (
        <ScrollView
          horizontal
          style={[styles.block, { backgroundColor: colors.elevation.level5 }]}
          contentContainerStyle={styles.blockInside}
        >
          <Text selectable style={styles.code}>
            {token.text}
          </Text>
        </ScrollView>
      );
    case "blockquote":
      return (
        <View style={[styles.quote, { borderColor: colors.outline }]}>
          <Blocks tokens={token.tokens ?? []} />
        </View>
      );
    case "list": {
      const list = token as Tokens.List;
      return (
        <View style={styles.list}>
          {list.items.map((item, index) => (
            <View
              // biome-ignore lint/suspicious/noArrayIndexKey: items never move
              key={index}
              style={styles.item}
            >
              <Text variant="bodyLarge" style={styles.mark}>
                {list.ordered ? `${Number(list.start || 1) + index}.` : "•"}
              </Text>
              <View style={styles.itemText}>
                <Blocks tokens={item.tokens} />
              </View>
            </View>
          ))}
        </View>
      );
    }
    case "table":
      return <Table table={token as Tokens.Table} />;
    case "hr":
      return (
        <View
          style={[styles.rule, { backgroundColor: colors.outlineVariant }]}
        />
      );
    default:
      return (
        <Text selectable variant="bodyLarge">
          {"tokens" in token && token.tokens !== undefined ? (
            <Inline tokens={token.tokens} />
          ) : (
            readable("text" in token ? token.text : token.raw)
          )}
        </Text>
      );
  }
}

const Blocks = ({ tokens }: { tokens: readonly Token[] }) =>
  tokens.map((token, index) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: an answer only grows at its end
    <Block key={index} token={token} />
  ));

export const Markdown = memo(function Markdown({ text }: { text: string }) {
  const tokens = useMemo(() => lexer(text), [text]);
  return (
    <View style={styles.all}>
      <Blocks tokens={tokens} />
    </View>
  );
});

const styles = StyleSheet.create({
  all: { gap: 12 },
  bold: { fontWeight: "700" },
  italic: { fontStyle: "italic" },
  struck: { textDecorationLine: "line-through" },
  link: { textDecorationLine: "underline" },
  code: { fontFamily: "monospace", fontSize: 14 },
  block: { borderRadius: 12 },
  blockInside: { padding: 12 },
  quote: { borderLeftWidth: 3, paddingLeft: 12, gap: 8 },
  list: { gap: 6 },
  item: { flexDirection: "row" },
  mark: { width: 24 },
  itemText: { flex: 1, gap: 6 },
  rule: { height: 1 },
  table: { flexDirection: "row", borderWidth: 1, borderRadius: 12 },
  column: { maxWidth: 260 },
  cell: { paddingHorizontal: 12, paddingVertical: 8 },
  below: { borderTopWidth: StyleSheet.hairlineWidth },
});
