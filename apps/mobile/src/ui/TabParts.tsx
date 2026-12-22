import { View } from "react-native";
import { Icon } from "./Icon";
import type { IconName } from "./icons";
import { Text } from "./Text";
import { makeStyles } from "./theme";

/** The bar grows with its labels up to this multiple, so the labels are never clipped (e2e a11y pass, T069). */
const TAB_LABEL_MAX_FONT_SCALE = 2;

const useStyles = makeStyles((t) => ({
  label: { alignItems: "center" as const, alignSelf: "stretch" as const, gap: t.space.xs },
  iconBox: { alignItems: "center" as const, justifyContent: "center" as const },
  badge: {
    position: "absolute" as const,
    top: -t.space.xs,
    right: -t.space.md,
    minWidth: t.space.lg,
    paddingHorizontal: t.space.xs,
    borderRadius: t.radius.full,
    backgroundColor: t.color.danger,
    alignItems: "center" as const,
  },
}));

/** A tab's icon, with an optional count on it. */
export function TabIcon({
  icon,
  focused,
  badge,
}: {
  icon: IconName;
  focused: boolean;
  /** A count (Chat's unread, admin mode's "to sort out") ("3", "99+"); the tab's own accessibility label says it, so this is not read twice. */
  badge?: string | undefined;
}) {
  const styles = useStyles();
  return (
    <View style={styles.iconBox}>
      <Icon name={icon} color={focused ? "onEmphasis" : "textMuted"} />
      {badge ? (
        <View style={styles.badge} importantForAccessibility="no-hide-descendants">
          <Text
            variant="caption"
            tone="onDanger"
            numberOfLines={1}
            maxFontSizeMultiplier={TAB_LABEL_MAX_FONT_SCALE}
          >
            {badge}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/** A tab's label: it scales to 2x, shrinking to fit its tab. */
export function TabLabel({ title, focused }: { title: string; focused: boolean }) {
  const styles = useStyles();
  return (
    <View style={styles.label}>
      <Text
        variant="label"
        color={focused ? "onEmphasis" : "textMuted"}
        numberOfLines={1}
        // At the largest sizes a label is wider than a fifth of an SE screen: shrink to fit rather than clip.
        // Fills the tab width (label `alignSelf: stretch`) so iOS can measure.
        adjustsFontSizeToFit
        minimumFontScale={0.7}
        maxFontSizeMultiplier={TAB_LABEL_MAX_FONT_SCALE}
      >
        {title}
      </Text>
    </View>
  );
}
