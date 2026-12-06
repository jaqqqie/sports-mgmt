import { View } from "react-native";
import { FilterButton, makeStyles, TextField } from "@/ui";
import { FORM } from "./wording";

const useStyles = makeStyles((t) => ({
  chips: { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: t.space.sm },
}));

/**
 * Location, typed in (FR-004), with up to five places this org has used before as buttons under the field, most used first (the
 * server's list). Tapping one fills the field; the one that matches what is typed is selected.
 */
export function LocationField({
  value,
  onChange,
  suggestions,
  error,
  maxLength,
}: {
  value: string;
  onChange: (next: string) => void;
  suggestions: readonly string[];
  error: string | undefined;
  maxLength: number;
}) {
  const styles = useStyles();
  return (
    <View>
      <TextField
        label={FORM.location}
        value={value}
        onChangeText={onChange}
        error={error}
        errorInLabel
        maxLength={maxLength}
        autoCapitalize="words"
        testID="add-event-location"
      />
      {suggestions.length > 0 ? (
        <View style={styles.chips}>
          {suggestions.map((s, i) => (
            <FilterButton
              key={s}
              label={s}
              selected={value === s}
              onPress={() => onChange(s)}
              testID={`add-event-location-chip-${i}`}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}
