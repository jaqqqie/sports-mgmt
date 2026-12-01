import type { ColorRole, TypeRole } from "@sm/theme";
import { type ComponentProps, useMemo } from "react";
import { Text as RNText, type TextStyle } from "react-native";
import { useTheme } from "./theme";

/** Dynamic Type: text always scales with the OS setting, up to this multiple (never below 2; FR-030). */
export const MAX_FONT_SCALE = 3;
/** The 32 pt display heading stops at 2x: at 3x a word such as "Account" no longer fits a phone and breaks mid-word. */
export const DISPLAY_MAX_FONT_SCALE = 2;

export type TextTone =
  | "default"
  | "muted"
  | "danger"
  | "accent"
  | "success"
  | "onAccent"
  | "onDanger";
const TONE_COLOR: Record<TextTone, ColorRole> = {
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
  align?: "left" | "center";
};

export function Text({ variant = "body", tone = "default", align, ...rest }: TextProps) {
  const t = useTheme();
  const spec = t.type[variant];
  const style = useMemo<TextStyle>(
    () => ({
      fontSize: spec.fontSize,
      lineHeight: spec.lineHeight,
      fontWeight: spec.fontWeight,
      fontFamily: t.font.family[spec.family],
      color: t.color[TONE_COLOR[tone]],
      ...(align ? { textAlign: align } : null),
    }),
    [spec, t, tone, align],
  );
  return (
    <RNText
      maxFontSizeMultiplier={variant === "display" ? DISPLAY_MAX_FONT_SCALE : MAX_FONT_SCALE}
      {...rest}
      style={style}
    />
  );
}

export type HeadingProps = Omit<TextProps, "variant" | "accessibilityRole"> & {
  level?: Extract<TypeRole, "display" | "title" | "heading">;
};

/** A heading: announced as a header so screen-reader users can jump between sections. */
export function Heading({ level = "title", ...rest }: HeadingProps) {
  return <Text {...rest} variant={level} accessibilityRole="header" />;
}
