import { BlurView } from "expo-blur";
import type { ReactNode } from "react";
import { type LayoutChangeEvent, Platform, StyleSheet, View, type ViewStyle } from "react-native";
import { useReduceTransparency } from "./accessibilitySettings";
import { makeStyles, useTheme } from "./theme";

/**
 * Pure rule (unit-tested): glass is drawn with a real blur only on iOS and only while Reduce Transparency is off; Android (where a
 * blur is costly and uneven) and Reduce Transparency get a solid surface with the same border and shadow.
 */
export function glassMode(os: string, reduceTransparency: boolean): "blur" | "solid" {
  return os === "ios" && !reduceTransparency ? "blur" : "solid";
}

const useStyles = makeStyles((t) => ({
  // The shadow sits on this view, which does not clip; the clip (rounded blur) is the layer inside.
  outer: {
    borderWidth: t.size.hairline,
    shadowColor: t.glass.shadow.color,
    shadowOpacity: t.glass.shadow.opacity,
    shadowRadius: t.glass.shadow.radius,
    shadowOffset: { width: 0, height: t.glass.shadow.offsetY },
    elevation: t.glass.shadow.elevation,
  },
  layer: { position: "absolute" as const, inset: 0, overflow: "hidden" as const },
  fill: { position: "absolute" as const, inset: 0, backgroundColor: t.glass.fill },
  solid: { position: "absolute" as const, inset: 0, backgroundColor: t.color.surface },
}));

export type GlassProps = {
  children?: ReactNode;
  /** Corner radius; the tab bar's by default. */
  radius?: number;
  style?: ViewStyle;
  testID?: string;
  onLayout?: (e: LayoutChangeEvent) => void;
};

/**
 * Direction G's glass (HANDOFF "Design tokens"): a light blur under a white 72% fill, a white 1 px border and a soft shadow. With
 * Reduce Transparency on, or on Android, a solid white surface with the same border and shadow. Content is drawn on top.
 */
export function Glass({ children, radius, style, testID, onLayout }: GlassProps) {
  const styles = useStyles();
  const t = useTheme();
  const reduceTransparency = useReduceTransparency();
  const mode = glassMode(Platform.OS, reduceTransparency);
  const r = radius ?? t.radius.bar;
  return (
    <View
      testID={testID}
      onLayout={onLayout}
      style={[styles.outer, { borderRadius: r, borderColor: t.glass.border }, style]}
    >
      <View style={[styles.layer, { borderRadius: r }]} pointerEvents="none">
        {mode === "blur" ? (
          <>
            <BlurView intensity={t.glass.blur} tint="light" style={StyleSheet.absoluteFill} />
            <View style={styles.fill} />
          </>
        ) : (
          <View style={styles.solid} testID={testID ? `${testID}-solid` : undefined} />
        )}
      </View>
      {children}
    </View>
  );
}
