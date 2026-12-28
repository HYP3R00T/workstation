// The parts of a question that are filled in: choices, yes or no, text, and forms of them.
import type { AskField, AskOption, FormAnswer } from "@workstation/protocol";
import { StyleSheet, View } from "react-native";
import {
  Icon,
  SegmentedButtons,
  Text,
  TextInput,
  TouchableRipple,
  useTheme,
} from "react-native-paper";

/** What a choice does to the action it is about, where the label alone may not say so. */
const EFFECT = {
  approve: "Allows it",
  hold: "Keeps it waiting",
  decline: "Refuses it",
} as const;

export function Choices({
  options,
  many,
  picked,
  onChange,
}: {
  options: readonly Pick<AskOption, "id" | "label" | "reason" | "effect">[];
  many: boolean;
  picked: readonly string[];
  onChange: (picked: string[]) => void;
}) {
  const { colors } = useTheme();
  return options.map(({ id, label, reason, effect }) => {
    const on = picked.includes(id);
    const about = [reason, effect && EFFECT[effect]]
      .filter(Boolean)
      .join(" · ");
    return (
      <TouchableRipple
        key={id}
        accessibilityRole={many ? "checkbox" : "radio"}
        accessibilityState={{ checked: on }}
        style={styles.choice}
        onPress={() =>
          onChange(
            !many
              ? [id]
              : on
                ? picked.filter((one) => one !== id)
                : [...picked, id],
          )
        }
      >
        <View style={styles.choiceInside}>
          <Icon
            source={
              many
                ? on
                  ? "checkbox-marked"
                  : "checkbox-blank-outline"
                : on
                  ? "radiobox-marked"
                  : "radiobox-blank"
            }
            size={24}
            color={on ? colors.primary : colors.onSurfaceVariant}
          />
          <View style={styles.choiceWords}>
            <Text variant="bodyLarge">{label}</Text>
            {about === "" ? null : (
              <Text
                variant="bodyMedium"
                style={{ color: colors.onSurfaceVariant }}
              >
                {about}
              </Text>
            )}
          </View>
        </View>
      </TouchableRipple>
    );
  });
}

export const YesNo = ({
  value,
  onChange,
}: {
  value: boolean | undefined;
  onChange: (yes: boolean) => void;
}) => (
  <SegmentedButtons
    value={value === undefined ? "" : value ? "yes" : "no"}
    onValueChange={(next) => onChange(next === "yes")}
    buttons={[
      { value: "yes", label: "Yes", showSelectedCheck: true },
      { value: "no", label: "No", showSelectedCheck: true },
    ]}
  />
);

function Field({
  field,
  value,
  onChange,
}: {
  field: AskField;
  value: FormAnswer[string] | undefined;
  onChange: (value: FormAnswer[string] | undefined) => void;
}) {
  const { kind, optional, options = [] } = field;
  const label = optional === true ? `${field.label} (optional)` : field.label;
  if (kind === "confirm" || kind === "single" || kind === "multi")
    return (
      <View style={styles.field}>
        <Text variant="titleSmall">{label}</Text>
        {kind === "confirm" ? (
          <YesNo
            value={typeof value === "boolean" ? value : undefined}
            onChange={onChange}
          />
        ) : (
          <Choices
            options={options}
            many={kind === "multi"}
            picked={
              Array.isArray(value)
                ? value
                : typeof value === "string"
                  ? [value]
                  : []
            }
            onChange={(picked) =>
              onChange(kind === "multi" ? picked : picked[0])
            }
          />
        )}
      </View>
    );
  return (
    <TextInput
      mode="outlined"
      label={label}
      accessibilityLabel={label}
      defaultValue={value === undefined ? "" : String(value)}
      multiline={kind === "long"}
      keyboardType={kind === "number" ? "numbers-and-punctuation" : "default"}
      {...(kind === "date" ? { placeholder: "2027-01-31" } : {})}
      onChangeText={(text) =>
        onChange(
          text.trim() === ""
            ? undefined
            : kind === "number"
              ? Number(text.replace(",", "."))
              : text,
        )
      }
    />
  );
}

export const Form = ({
  fields,
  form,
  onChange,
}: {
  fields: readonly AskField[];
  form: FormAnswer;
  onChange: (form: FormAnswer) => void;
}) =>
  fields.map((field) => (
    <Field
      key={field.id}
      field={field}
      value={form[field.id]}
      onChange={(value) => {
        const { [field.id]: _, ...rest } = form;
        onChange(value === undefined ? rest : { ...rest, [field.id]: value });
      }}
    />
  ));

const styles = StyleSheet.create({
  choice: { borderRadius: 12 },
  choiceInside: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    minHeight: 56,
    paddingVertical: 4,
  },
  choiceWords: { flex: 1 },
  field: { gap: 8 },
});
