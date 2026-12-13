import { type ColorRole, fontFor, type TypeRole } from "@sm/theme";
import { type ComponentProps, createContext, useContext, useMemo } from "react";
import { Text as RNText, type TextStyle } from "react-native";
import { useTheme } from "./theme";

/** Dynamic Type: text always scales with the OS setting, up to this multiple (never below 2; FR-030). */
export const MAX_FONT_SCALE = 3;
/** The 32 pt display heading stops at 2x: at 3x a word such as "Account" no longer fits a phone and breaks mid-word. */
export const DISPLAY_MAX_FONT_SCALE = 2;

/** A cap that text below this point must not exceed (a Row sets 2): `Text` takes the lower of it and its own cap. */
export const MaxFontScaleContext = createContext<number | null>(null);

export type TextTone =
  | "default"
  | "muted"
  | "danger"
  | "accent"
  | "success"
  | "onAccent"
  | "onDanger";
export const TONE_COLOR: Record<TextTone, ColorRole> = {
  default: "text",
  muted: "textMuted",
  danger: "danger",
  accent: "accent",
  success: "success",
  onAccent: "onAccent",
  onDanger: "onDanger",
};

export type TextProps = Omit<ComponentProps<typeof RNText>, "style" | "allowFontScaling"> & {
  /** Type style from the theme (`TypeRole`). `role` stays React Native's accessibility role. */
  variant?: TypeRole;
  tone?: TextTone;
  /** A theme colour role; overrides `tone` (for colours no tone covers, such as a status label's ink). */
  color?: ColorRole;
  align?: "left" | "center";
  /** Underlined: a link inside running text, so colour is not its only cue (023: in Scoreboard, `accent` is the ink's navy). */
  underline?: boolean;
  /** In the label's face and weight at this variant's size: a mention inside running text (023, same reason). */
  strong?: boolean;
};

export function Text({
  variant = "body",
  tone = "default",
  color,
  align,
  underline,
  strong,
  ...rest
}: TextProps) {
  const t = useTheme();
  const cap = useContext(MaxFontScaleContext);
  const own = variant === "display" ? DISPLAY_MAX_FONT_SCALE : MAX_FONT_SCALE;
  const spec = t.type[variant];
  const style = useMemo<TextStyle>(
    () => ({
      fontSize: spec.fontSize,
      lineHeight: spec.lineHeight,
      ...fontFor(t, strong ? "label" : variant),
      color: t.color[color ?? TONE_COLOR[tone]],
      ...(align ? { textAlign: align } : null),
      ...(underline ? { textDecorationLine: "underline" as const } : null),
    }),
    [spec, t, variant, tone, color, align, underline, strong],
  );
  return <RNText maxFontSizeMultiplier={Math.min(cap ?? own, own)} {...rest} style={style} />;
}

export type HeadingProps = Omit<TextProps, "variant" | "accessibilityRole"> & {
  level?: Extract<TypeRole, "display" | "title" | "heading">;
};

/** A heading: announced as a header so screen-reader users can jump between sections. */
export function Heading({ level = "title", ...rest }: HeadingProps) {
  return <Text {...rest} variant={level} accessibilityRole="header" />;
}
