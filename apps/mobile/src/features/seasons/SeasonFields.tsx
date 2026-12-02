import { SPORTS } from "@sm/domain";
import type { ComponentRef, Ref } from "react";
import { View } from "react-native";
import { AlertText } from "@/features/common/errors";
import { DateField, makeStyles, RadioGroup, RadioOption, TextField } from "@/ui";
import { SEASON_FORM, SPORT_LABELS } from "./wording";

const useStyles = makeStyles((t) => ({ column: { gap: t.space.lg } }));

/** The season's own fields, as typed (dates `YYYY-MM-DD`, empty string while unset). */
export type SeasonFieldValues = {
  name: string;
  sport: string;
  startDate: string;
  endDate: string;
  ageAsOf: string;
};

export type SeasonFieldErrors = Partial<Record<keyof SeasonFieldValues, string>>;

export const EMPTY_SEASON_FIELDS: SeasonFieldValues = {
  name: "",
  sport: "",
  startDate: "",
  endDate: "",
  ageAsOf: "",
};

export type SeasonFieldsProps = {
  values: SeasonFieldValues;
  errors: SeasonFieldErrors;
  /** One field changed; the screen clears that field's error. */
  onChange: <K extends keyof SeasonFieldValues>(field: K, value: SeasonFieldValues[K]) => void;
  /** testID prefix: `season-new` (wizard) or `season-edit` (edit form) -> `<prefix>-name`, `-sport-<s>`, `-start`, `-end`, `-asof`. */
  testIDPrefix: string;
  /** The name field, so the screen can focus it. */
  nameRef?: Ref<ComponentRef<typeof TextField>>;
  onSubmitName?: () => void;
};

/**
 * Name, sport and the three dates (wizard step 1 and Edit season share it; plan D14). Errors are plain
 * messages from `seasonFieldError`; each sits under its field with `<testID>-error`.
 */
export function SeasonFields({
  values,
  errors,
  onChange,
  testIDPrefix,
  nameRef,
  onSubmitName,
}: SeasonFieldsProps) {
  const styles = useStyles();
  const year = values.startDate.slice(0, 4);
  return (
    <View style={styles.column}>
      <TextField
        ref={nameRef}
        testID={`${testIDPrefix}-name`}
        label={SEASON_FORM.name}
        value={values.name}
        onChangeText={(t) => onChange("name", t)}
        error={errors.name}
        autoCapitalize="words"
        autoComplete="off"
        textContentType="none"
        returnKeyType="done"
        {...(onSubmitName ? { onSubmitEditing: onSubmitName } : {})}
      />
      <RadioGroup label={SEASON_FORM.sport}>
        {SPORTS.map((s) => (
          <RadioOption
            key={s}
            testID={`${testIDPrefix}-sport-${s}`}
            label={SPORT_LABELS[s]}
            selected={values.sport === s}
            onPress={() => onChange("sport", s)}
          />
        ))}
        {errors.sport ? (
          <AlertText message={errors.sport} testID={`${testIDPrefix}-sport-error`} />
        ) : null}
      </RadioGroup>
      <DateField
        testID={`${testIDPrefix}-start`}
        label={SEASON_FORM.startDate}
        value={values.startDate || null}
        onChange={(iso) => onChange("startDate", iso)}
        error={errors.startDate}
      />
      <DateField
        testID={`${testIDPrefix}-end`}
        label={SEASON_FORM.endDate}
        value={values.endDate || null}
        {...(values.startDate ? { initialValue: values.startDate } : {})}
        onChange={(iso) => onChange("endDate", iso)}
        error={errors.endDate}
      />
      <DateField
        testID={`${testIDPrefix}-asof`}
        label={SEASON_FORM.ageAsOf}
        value={values.ageAsOf || null}
        {...(year ? { initialValue: `${year}-09-01` } : {})}
        onChange={(iso) => onChange("ageAsOf", iso)}
        error={errors.ageAsOf}
      />
    </View>
  );
}
