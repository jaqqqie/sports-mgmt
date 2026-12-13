import { fontFor } from "@sm/theme";
import { Text as RNText } from "react-native";
import { MAX_FONT_SCALE, type TextProps } from "./Text";
import { makeStyles, useTheme } from "./theme";

const useStyles = makeStyles((t) => ({
  struck: { textDecorationLine: "line-through" as const, color: t.color.textMuted },
}));

/**
 * Text drawn struck through, in the muted colour: a cancelled event's line (011). The strike is never the only signal: the row also
 * says "Cancelled · <Reason>" in words and in its accessibility label.
 */
export function StruckText({ variant = "body", ...rest }: Omit<TextProps, "tone" | "align">) {
  const styles = useStyles();
  const t = useTheme();
  const spec = t.type[variant];
  return (
    <RNText
      maxFontSizeMultiplier={MAX_FONT_SCALE}
      {...rest}
      style={[
        {
          fontSize: spec.fontSize,
          lineHeight: spec.lineHeight,
          ...fontFor(t, variant),
        },
        styles.struck,
      ]}
    />
  );
}
