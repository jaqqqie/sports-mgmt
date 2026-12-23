import type { ChildItem } from "@sm/domain";
import type { ComponentProps } from "react";
import { View } from "react-native";
import { CheckboxRow, makeStyles, Text, TextField } from "@/ui";
import { type FieldErrors, ITEM_FIELDS, type ItemForm } from "./detailsModel";
import { DETAILS, FIELD_LABELS, ITEM_LABELS } from "./detailsWording";

const useStyles = makeStyles((t) => ({ fields: { gap: t.space.sm } }));

type InputProps = Partial<ComponentProps<typeof TextField>>;
const words: InputProps = { autoCapitalize: "words" };
const INPUT: Record<string, InputProps> = {
  line1: { ...words, maxLength: 100 },
  line2: { ...words, maxLength: 100 },
  city: { ...words, maxLength: 60 },
  state: { autoCapitalize: "characters", maxLength: 2 },
  zip: { keyboardType: "numbers-and-punctuation", maxLength: 10 },
  name: { ...words, maxLength: 100 },
  relationship: { maxLength: 40 },
  phone: { keyboardType: "phone-pad" },
  note: { multiline: true, maxLength: 1000 },
  company: { ...words, maxLength: 100 },
  policyNumber: { autoCapitalize: "characters", maxLength: 50 },
  school: { ...words, maxLength: 100 },
  district: { ...words, maxLength: 100 },
};

/** The fields of one child item. Each is named by its item too, so two "Name" fields are told apart. */
export function ItemFields({
  item,
  form,
  errors,
  onChange,
}: {
  item: ChildItem;
  form: ItemForm;
  errors: FieldErrors | undefined;
  onChange: (next: ItemForm) => void;
}) {
  const styles = useStyles();
  const nothing = item === "health" && form.nothing === "true";
  return (
    <View style={styles.fields}>
      {item === "health" ? (
        <CheckboxRow
          label={DETAILS.nothing}
          testID="details-health-nothing"
          checked={nothing}
          onChange={(next) => onChange({ ...form, nothing: next ? "true" : "" })}
        />
      ) : null}
      {nothing
        ? null
        : ITEM_FIELDS[item].map((field) => (
            <TextField
              key={field}
              {...INPUT[field]}
              testID={`details-${item}-${field}`}
              label={FIELD_LABELS[field as keyof typeof FIELD_LABELS]}
              spokenLabel={`${ITEM_LABELS[item]}, ${FIELD_LABELS[field as keyof typeof FIELD_LABELS]}`}
              value={form[field] ?? ""}
              onChangeText={(text) => onChange({ ...form, [field]: text })}
              error={errors?.[field]}
              autoComplete="off"
              textContentType="none"
            />
          ))}
      {errors?._ ? (
        <Text tone="danger" accessibilityRole="alert" testID={`details-${item}-error`}>
          {errors._}
        </Text>
      ) : null}
    </View>
  );
}

/** A8: who else will see the address, wherever it is entered. */
export function SeenBy({ names }: { names: readonly string[] }) {
  return names.length === 0 ? null : (
    <Text variant="caption" tone="muted" testID="details-address-seen-by">
      {DETAILS.seenBy(names)}
    </Text>
  );
}
