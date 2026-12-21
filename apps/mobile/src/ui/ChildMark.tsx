import { childColor, fontFor } from "@sm/theme";
import { Text as RNText, View } from "react-native";
import { makeStyles } from "./theme";

/** The mark's own size is fixed, so its letter scales only this far, the floor the a11y check allows (the name beside it scales fully). */
const MARK_MAX_FONT_SCALE = 2;
const DEFAULT_SIZE = 32;

const useStyles = makeStyles((t) => ({
  circle: {
    borderRadius: t.radius.full,
    alignItems: "center" as const,
    justifyContent: "center" as const,
  },
  letter: {
    color: t.color.onAccent,
    // The heading role is the 800 weight (the face, or the weight with the system-font fallback).
    ...fontFor(t, "heading"),
    textAlign: "center" as const,
  },
}));

/** The letter a child's mark shows: the first letter of their name, capitalised ("" for a blank name). */
export function childLetter(name: string): string {
  const first = Array.from(name.trim())[0];
  return first === undefined ? "" : first.toUpperCase();
}

export type ChildMarkProps = {
  name: string;
  /** From the API (`colorSlot`): picks one of six colours, repeating after the sixth. */
  colorSlot: number;
  size?: number;
  testID?: string;
};

/**
 * The child's colour and letter, a white letter on a circle. Always drawn next to the child's name, so it is hidden from
 * assistive tech (the name carries the meaning; colour is never the only cue).
 */
export function ChildMark({ name, colorSlot, size = DEFAULT_SIZE, testID }: ChildMarkProps) {
  const styles = useStyles();
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      testID={testID}
      style={[styles.circle, { width: size, height: size, backgroundColor: childColor(colorSlot) }]}
    >
      <RNText
        importantForAccessibility="no"
        maxFontSizeMultiplier={MARK_MAX_FONT_SCALE}
        style={[styles.letter, { fontSize: Math.round(size * 0.4) }]}
      >
        {childLetter(name)}
      </RNText>
    </View>
  );
}
