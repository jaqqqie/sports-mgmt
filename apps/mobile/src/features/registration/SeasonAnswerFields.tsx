import { SIZES, type SignupItem, VOLUNTEER_ROLES } from "@sm/domain";
import { View } from "react-native";
import { CheckboxRow, FilterButton, makeStyles, Text, TextField } from "@/ui";
import type { SeasonDraft } from "./detailsModel";
import { ANSWER_LABELS, SIZE_LABELS, VOLUNTEER_LABELS } from "./detailsWording";

const useStyles = makeStyles((t) => ({
  all: { gap: t.space.lg },
  group: { gap: t.space.sm },
  chips: { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: t.space.sm },
}));

const SIZE_KEYS = ["jersey", "pants", "tshirt", "shorts"] as const;

/** What this season's sign-up asks beyond the child's own details. Everything here may be left empty. */
export function SeasonAnswerFields({
  items,
  draft,
  errors,
  onChange,
}: {
  items: readonly SignupItem[];
  draft: SeasonDraft;
  errors: Readonly<Record<string, string>>;
  onChange: (change: Partial<SeasonDraft>) => void;
}) {
  const styles = useStyles();
  const has = (i: SignupItem) => items.includes(i);
  const field = (
    key: "headIn" | "heightFt" | "heightInches" | "weightLb" | "tackleSeasons" | "jerseyNumbers",
    error: string | undefined,
  ) => (
    <TextField
      testID={`details-answer-${key}`}
      label={ANSWER_LABELS[key]}
      value={draft[key]}
      onChangeText={(text) => onChange({ [key]: text })}
      keyboardType={
        key === "jerseyNumbers" || key === "headIn" ? "numbers-and-punctuation" : "number-pad"
      }
      error={error}
    />
  );
  return (
    <View style={styles.all}>
      {SIZE_KEYS.filter(has).map((key) => (
        <View key={key} style={styles.group} testID={`details-answer-${key}`}>
          <Text variant="label">{ANSWER_LABELS[key]}</Text>
          <View style={styles.chips}>
            {SIZES.map((size) => (
              <FilterButton
                key={size}
                tick
                label={SIZE_LABELS[size]}
                selected={draft[key] === size}
                testID={`details-${key}-${size}`}
                // Pressed again: skipped.
                onPress={() => onChange({ [key]: draft[key] === size ? "" : size })}
              />
            ))}
          </View>
        </View>
      ))}
      {has("height_weight") ? (
        <>
          {field("heightFt", errors.heightIn)}
          {field("heightInches", undefined)}
          {field("weightLb", errors.weightLb)}
        </>
      ) : null}
      {has("helmet") ? field("headIn", errors.headIn) : null}
      {has("tackle") ? field("tackleSeasons", errors.tackleSeasons) : null}
      {has("jersey_numbers") ? field("jerseyNumbers", errors.jerseyNumbers) : null}
      {has("volunteer") ? (
        <View style={styles.group}>
          <Text variant="label">{ANSWER_LABELS.volunteer}</Text>
          {VOLUNTEER_ROLES.map((role) => (
            <CheckboxRow
              key={role}
              label={VOLUNTEER_LABELS[role]}
              testID={`details-volunteer-${role}`}
              checked={draft.volunteer.includes(role)}
              onChange={(on) =>
                onChange({
                  volunteer: VOLUNTEER_ROLES.filter((r) =>
                    r === role ? on : draft.volunteer.includes(r),
                  ),
                })
              }
            />
          ))}
        </View>
      ) : null}
      {has("siblings") ? (
        <View style={styles.group}>
          <Text variant="label">{ANSWER_LABELS.siblingsTogether}</Text>
          <View style={styles.chips}>
            {(["yes", "no"] as const).map((v) => (
              <FilterButton
                key={v}
                tick
                label={v === "yes" ? "Yes" : "No"}
                selected={draft.siblings === v}
                testID={`details-siblings-${v}`}
                onPress={() => onChange({ siblings: draft.siblings === v ? "" : v })}
              />
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );
}
