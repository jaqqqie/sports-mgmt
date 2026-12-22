import { Pressable, View } from "react-native";
import { Icon } from "./Icon";
import { Text } from "./Text";
import { makeStyles } from "./theme";

/** A tile is a third of the width, so its words stop at the floor the a11y check allows; the tiles wrap at large text. */
const TILE_MAX_FONT_SCALE = 2;

const useStyles = makeStyles((t) => ({
  tile: {
    flexGrow: 1,
    flexBasis: 0,
    // Wide enough for "No division" on one line; three fit side by side on an iPhone SE at the standard size.
    minWidth: t.size.minTapTarget * 2,
    minHeight: t.size.minTapTarget,
    paddingHorizontal: t.space.md,
    paddingVertical: t.space.sm,
    borderRadius: t.radius.lg,
    backgroundColor: t.color.surface,
  },
  selected: { backgroundColor: t.color.emphasis },
  pressed: { opacity: 0.85 },
  count: { flexDirection: "row" as const, alignItems: "center" as const, gap: t.space.xs },
}));

/**
 * One of a few filters drawn as a tile, its count above its name (039, H-3). The selected one is filled and reported as `selected`.
 * `attention` puts the warning triangle beside a count that is not zero.
 */
export function FilterTile({
  label,
  count,
  selected,
  attention = false,
  onPress,
  testID,
}: {
  label: string;
  count: number;
  selected: boolean;
  attention?: boolean;
  onPress: () => void;
  testID: string;
}) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${count}`}
      accessibilityState={{ selected }}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [styles.tile, selected && styles.selected, pressed && styles.pressed]}
    >
      <View style={styles.count}>
        <Text
          variant="title"
          color={selected ? "onEmphasis" : "text"}
          importantForAccessibility="no"
          maxFontSizeMultiplier={TILE_MAX_FONT_SCALE}
        >
          {String(count)}
        </Text>
        {attention && count > 0 ? (
          <Icon name="changed" small color={selected ? "onEmphasis" : "onStatusWarning"} />
        ) : null}
      </View>
      <Text
        variant="caption"
        strong
        color={selected ? "onEmphasisMuted" : "textMuted"}
        importantForAccessibility="no"
        maxFontSizeMultiplier={TILE_MAX_FONT_SCALE}
      >
        {label}
      </Text>
    </Pressable>
  );
}
