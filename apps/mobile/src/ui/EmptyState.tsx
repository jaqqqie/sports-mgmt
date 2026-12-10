import { View } from "react-native";
import { Button } from "./Button";
import { Text } from "./Text";
import { makeStyles } from "./theme";

const useStyles = makeStyles((t) => ({
  box: {
    backgroundColor: t.color.surface,
    borderRadius: t.radius.md,
    borderWidth: t.size.hairline,
    borderColor: t.color.border,
    padding: t.space.lg,
    gap: t.space.sm,
  },
  actions: { flexDirection: "row" as const, justifyContent: "flex-start" as const },
}));

export type EmptyStateProps = {
  /** The screen's sentence, on the element carrying `testID` (phone tests read the id and the words). */
  title: string;
  /** What happens next, when the title doesn't say. */
  body?: string;
  action?: { label: string; onPress: () => void };
  testID: string;
};

/** A list with nothing in it: what is missing, what happens next, and the one button that fixes it. */
export function EmptyState({ title, body, action, testID }: EmptyStateProps) {
  const styles = useStyles();
  return (
    <View style={styles.box}>
      <Text variant="heading" testID={testID}>
        {title}
      </Text>
      {body ? (
        <Text variant="body" tone="muted">
          {body}
        </Text>
      ) : null}
      {action ? (
        <View style={styles.actions}>
          <Button label={action.label} variant="secondary" onPress={action.onPress} />
        </View>
      ) : null}
    </View>
  );
}
