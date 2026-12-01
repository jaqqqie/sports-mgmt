import { View } from "react-native";
import { Text } from "./Text";
import { makeStyles } from "./theme";

/** The circle is a fixed size, so its initials scale only this far, the floor the a11y check allows (the name next to it scales fully). */
const AVATAR_MAX_FONT_SCALE = 2;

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
}));

export type AvatarProps = {
  /** One or two letters. */
  initials: string;
  /** Who this is ("Sam Rivera"). Required: the initials alone are not a name. */
  label: string;
  testID?: string;
};

export function Avatar({ initials, label, testID }: AvatarProps) {
  const styles = useStyles();
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      testID={testID}
      style={styles.circle}
    >
      <Text
        variant="label"
        importantForAccessibility="no"
        maxFontSizeMultiplier={AVATAR_MAX_FONT_SCALE}
      >
        {initials}
      </Text>
    </View>
  );
}
