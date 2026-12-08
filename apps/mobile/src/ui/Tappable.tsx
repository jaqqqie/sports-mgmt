import type { ComponentRef, ReactNode, Ref } from "react";
import { Pressable } from "react-native";
import { makeStyles } from "./theme";

const useStyles = makeStyles((t) => ({
  plain: { minHeight: t.size.minTapTarget, borderRadius: t.radius.md },
  fill: { flex: 1 },
  chip: {
    minHeight: t.size.minTapTarget,
    minWidth: t.size.minTapTarget,
    paddingHorizontal: t.space.md,
    borderRadius: t.radius.full,
    borderWidth: t.size.hairline,
    borderColor: t.color.border,
    backgroundColor: t.color.surface,
    flexDirection: "row" as const,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    gap: t.space.xs,
  },
  chipOn: { borderWidth: t.size.hairline * 2, borderColor: t.color.accent },
  quote: {
    minHeight: t.size.minTapTarget,
    paddingHorizontal: t.space.md,
    paddingVertical: t.space.xs,
    borderLeftWidth: t.size.hairline * 3,
    borderLeftColor: t.color.accent,
    backgroundColor: t.color.surfaceRaised,
    borderRadius: t.radius.sm,
    justifyContent: "center" as const,
  },
  highlight: {
    borderWidth: t.size.hairline * 2,
    borderColor: t.color.accent,
    backgroundColor: t.color.surfaceRaised,
  },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.5 },
}));

export type TappableProps = {
  /** Accessible name. Required: a pressable without one says nothing to a screen reader. */
  label: string;
  children: ReactNode;
  onPress?: (() => void) | undefined;
  /** Long press (a chat post's menu, who reacted). Everything it does must also be reachable through `actions`. */
  onLongPress?: (() => void) | undefined;
  role?: "button" | "link";
  /** Reported as `accessibilityState.selected` (a reaction chip that includes me). */
  selected?: boolean;
  disabled?: boolean;
  hint?: string;
  /** The same things a long press or a swipe does, offered to a screen reader (FR-031). */
  actions?: ReadonlyArray<{ name: string; label: string }>;
  onAction?: (name: string) => void;
  /** `plain`: content with a 44 pt target; `chip`: a rounded pill; `quote`: a quoted-message block; `fill`: fills its parent (a sheet's dimmed backdrop). */
  look?: "plain" | "chip" | "quote" | "fill";
  /** Draws the on-state border (not colour alone). */
  on?: boolean;
  /** A brief highlight (the post a quote jumped to). */
  highlighted?: boolean;
  /**
   * False: the pressable is not itself an accessibility element, because a labelled parent already covers it (a quote
   * inside a post whose accessibility actions include "Go to quoted message").
   */
  accessible?: boolean;
  testID?: string;
  ref?: Ref<ComponentRef<typeof Pressable>>;
};

/**
 * A themed pressable for content that is not a button or a list row: a chat post (long press, actions), a reaction chip, a quoted
 * message. At least 44 pt in both directions. Every colour and size is a token.
 */
export function Tappable({
  label,
  children,
  onPress,
  onLongPress,
  role = "button",
  selected,
  disabled = false,
  hint,
  actions,
  onAction,
  look = "plain",
  on = false,
  highlighted = false,
  accessible = true,
  testID,
  ref,
}: TappableProps): ReactNode {
  const styles = useStyles();
  return (
    <Pressable
      ref={ref}
      accessible={accessible}
      accessibilityRole={accessible ? role : undefined}
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled, ...(selected === undefined ? null : { selected }) }}
      accessibilityActions={actions ? [...actions] : undefined}
      onAccessibilityAction={
        onAction
          ? (e: { nativeEvent: { actionName: string } }) => onAction(e.nativeEvent.actionName)
          : undefined
      }
      importantForAccessibility={accessible ? "auto" : "no"}
      disabled={disabled}
      onPress={onPress}
      onLongPress={onLongPress}
      testID={testID}
      style={({ pressed }) => [
        styles[look],
        look === "chip" && on && styles.chipOn,
        highlighted && styles.highlight,
        pressed && styles.pressed,
        disabled && styles.disabled,
      ]}
    >
      {children}
    </Pressable>
  );
}
