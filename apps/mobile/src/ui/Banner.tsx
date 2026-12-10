import { View } from "react-native";
import { Button } from "./Button";
import { Text } from "./Text";
import { makeStyles } from "./theme";

const useStyles = makeStyles((t) => ({
  banner: {
    borderRadius: t.radius.md,
    borderWidth: t.size.hairline,
    padding: t.space.md,
    gap: t.space.sm,
  },
  offline: { backgroundColor: t.color.surfaceRaised, borderColor: t.color.border },
  info: { backgroundColor: t.color.surfaceRaised, borderColor: t.color.border },
  error: { backgroundColor: t.color.surface, borderColor: t.color.danger },
  actions: { flexDirection: "row" as const, justifyContent: "flex-start" as const },
}));

export type BannerProps = {
  kind: "offline" | "info" | "error";
  message: string;
  /** Present: a Try again button is shown. */
  onRetry?: () => void;
};

/** Inline status message. Announced when it appears (alert role + polite live region). */
export function Banner({ kind, message, onRetry }: BannerProps) {
  const styles = useStyles();
  return (
    <View
      testID="banner"
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={[styles.banner, styles[kind]]}
    >
      <Text variant="body" tone={kind === "error" ? "danger" : "default"}>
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
