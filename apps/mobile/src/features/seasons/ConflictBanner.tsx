import type { EditConflict } from "@sm/contracts";
import { View } from "react-native";
import { makeStyles, Text } from "@/ui";
import { conflictText } from "./wording";

const useStyles = makeStyles((t) => ({
  banner: {
    borderRadius: t.radius.md,
    borderWidth: t.size.hairline,
    borderColor: t.color.danger,
    backgroundColor: t.color.surface,
    padding: t.space.md,
  },
}));

/**
 * FR-014 / SI-7: another admin saved first. "<Who> changed this <when>. Here's what's saved now." Who and when are
 * chosen separately (`conflictText`); the form below already shows what is saved. Announced when it appears.
 */
export function ConflictBanner({
  conflict,
  testID,
}: {
  conflict: Pick<EditConflict, "changedBy" | "changedAt">;
  testID: string;
}) {
  const styles = useStyles();
  return (
    <View
      testID={testID}
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={styles.banner}
    >
      <Text tone="danger">{conflictText(conflict.changedBy, conflict.changedAt)}</Text>
    </View>
  );
}
