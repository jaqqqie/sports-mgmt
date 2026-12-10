import { useEffect } from "react";
import { AccessibilityInfo, useWindowDimensions, View } from "react-native";
import { makeStyles, useTheme } from "./theme";

/** Rows and cards stop growing with text at this multiple, as row text does. */
const MAX_SCALE = 2;
/** A card shape is this many rows tall. */
const CARD_ROWS = 3;

const useStyles = makeStyles((t) => ({
  wrap: { gap: t.space.md },
  shape: { borderRadius: t.radius.md },
}));

export type PlaceholderProps = { rows?: number; kind?: "rows" | "card" };

/**
 * Stands in for a list or card while its first answer is on the way. Still (no animation); one "Loading" label for
 * screen readers, announced politely, the shapes hidden.
 */
export function Placeholder({ rows = 3, kind = "rows" }: PlaceholderProps) {
  const t = useTheme();
  const styles = useStyles();
  const { fontScale } = useWindowDimensions();
  // A row's height: its padding plus a title line and a subtitle line at the current text size.
  const lines =
    (t.type.body.lineHeight + t.type.caption.lineHeight) * Math.min(fontScale, MAX_SCALE);
  const rowHeight = Math.max(t.size.minTapTarget, Math.round(lines + 2 * t.space.md));
  const shape = [styles.shape, { backgroundColor: t.color.placeholder }];
  // iOS does not honour live regions: say it once when the placeholder appears.
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility("Loading");
  }, []);
  const hide = { accessible: false, importantForAccessibility: "no" } as const;
  return (
    <View
      testID="placeholder"
      accessible
      accessibilityLabel="Loading"
      accessibilityLiveRegion="polite"
      style={styles.wrap}
    >
      {kind === "card" ? (
        <View
          testID="placeholder-card"
          {...hide}
          style={[shape, { height: rowHeight * CARD_ROWS }]}
        />
      ) : (
        Array.from({ length: rows }, (_, i) => (
          // The shapes are identical and never reorder.
          // biome-ignore lint/suspicious/noArrayIndexKey: static list of identical shapes
          <View key={i} testID="placeholder-row" {...hide} style={[shape, { height: rowHeight }]} />
        ))
      )}
    </View>
  );
}
