import { View } from "react-native";
import { Button } from "./Button";
import { Text } from "./Text";
import { makeStyles } from "./theme";

const useStyles = makeStyles((t) => ({
  box: {
    backgroundColor: t.color.surface,
    borderColor: t.color.danger,
    borderRadius: t.radius.md,
    borderWidth: t.size.hairline,
    padding: t.space.md,
    gap: t.space.sm,
  },
  actions: { flexDirection: "row" as const, justifyContent: "flex-start" as const },
}));

export type ErrorBoxProps = {
  message: string;
  /** Present: a "Try again" button is shown. */
  onRetry?: () => void;
};

/** A load that failed: the message and Try again. Announced when it appears (alert role + polite live region). */
export function ErrorBox({ message, onRetry }: ErrorBoxProps) {
  const styles = useStyles();
  return (
    <View
      testID="banner"
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={styles.box}
    >
      <Text variant="body" tone="danger">
        {message}
      </Text>
      {onRetry ? (
        <View style={styles.actions}>
          <Button label="Try again" variant="secondary" onPress={onRetry} testID="banner-retry" />
        </View>
      ) : null}
    </View>
  );
}
