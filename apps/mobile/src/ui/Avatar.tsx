import { useWindowDimensions, View } from "react-native";
import { Text } from "./Text";
import { makeStyles } from "./theme";

/** The circle is a fixed size, so its initials scale only this far, the floor the a11y check allows (the name next to it scales fully). */
const AVATAR_MAX_FONT_SCALE = 2;

/** The chat post's avatar (G-3). Its letters outgrow it above this text size: it is drawn at the standard size then. */
const SMALL = 32;
const SMALL_MAX_FONT_SCALE = 1.5;

/** Pure rule: how wide a small avatar is drawn at this text size. */
export const smallAvatarSize = (fontScale: number, standard: number): number =>
  fontScale > SMALL_MAX_FONT_SCALE ? standard : SMALL;

const useStyles = makeStyles((t) => ({
  circle: {
    width: t.size.avatar,
    height: t.size.avatar,
    borderRadius: t.radius.full,
    backgroundColor: t.color.surfaceRaised,
    borderWidth: t.size.hairline,
    borderColor: t.color.border,
    alignItems: "center" as const,
    justifyContent: "center" as const,
  },
  small: { width: SMALL, height: SMALL, borderWidth: 0 },
  borderless: { borderWidth: 0 },
  ink: { backgroundColor: t.color.accent },
  quiet: { backgroundColor: t.color.statusNeutral },
}));

export type AvatarProps = {
  /** One or two letters. */
  initials: string;
  /** Who this is ("Sam Rivera"). Required: the initials alone are not a name. */
  label: string;
  /** A chat post's small filled circle: `ink` for the team's staff and admins, `quiet` for families (the role is also in words). */
  small?: "ink" | "quiet";
  testID?: string;
};

export function Avatar({ initials, label, small, testID }: AvatarProps) {
  const styles = useStyles();
  const { fontScale } = useWindowDimensions();
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      testID={testID}
      style={[
        styles.circle,
        small && (fontScale > SMALL_MAX_FONT_SCALE ? styles.borderless : styles.small),
        small && styles[small],
      ]}
    >
      <Text
        variant={small ? "caption" : "label"}
        strong={small !== undefined}
        tone={small === "ink" ? "onAccent" : "default"}
        importantForAccessibility="no"
        maxFontSizeMultiplier={AVATAR_MAX_FONT_SCALE}
      >
        {initials}
      </Text>
    </View>
  );
}
