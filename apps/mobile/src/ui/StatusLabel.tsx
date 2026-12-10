import type { ColorRole } from "@sm/theme";
import { View } from "react-native";
import { Icon } from "./Icon";
import type { IconName } from "./icons";
import { Text } from "./Text";
import { makeStyles, useTheme } from "./theme";

export type StatusTone = "positive" | "warning" | "danger" | "info" | "neutral";

const TINT: Record<StatusTone, ColorRole> = {
  positive: "statusPositive",
  warning: "statusWarning",
  danger: "statusDanger",
  info: "statusInfo",
  neutral: "statusNeutral",
};
const INK: Record<StatusTone, ColorRole> = {
  positive: "onStatusPositive",
  warning: "onStatusWarning",
  danger: "onStatusDanger",
  info: "onStatusInfo",
  neutral: "onStatusNeutral",
};

/** Status text stops growing at 2x, like row text (the canvas rule; never below 2). */
export const STATUS_MAX_FONT_SCALE = 2;

const useStyles = makeStyles((t) => ({
  label: {
    alignSelf: "flex-start" as const,
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: t.space.xs,
    paddingVertical: t.space.xs,
    paddingHorizontal: t.space.sm,
    borderRadius: t.radius.sm,
  },
}));

export type StatusLabelProps = {
  tone: StatusTone;
  text: string;
  /** A small icon beside the word (hidden from screen readers; the word says it). */
  icon?: IconName;
  testID?: string;
};

/** A short status word on a tint ("Current", "Urgent"). The word carries the meaning; the tint only helps. */
export function StatusLabel({ tone, text, icon, testID }: StatusLabelProps) {
  const t = useTheme();
  const styles = useStyles();
  return (
    <View style={[styles.label, { backgroundColor: t.color[TINT[tone]] }]}>
      {icon ? <Icon name={icon} color={INK[tone]} /> : null}
      <Text
        variant="label"
        color={INK[tone]}
        // The id sits on the word itself, so a phone test can match id and text on one element.
        testID={testID}
        maxFontSizeMultiplier={STATUS_MAX_FONT_SCALE}
      >
        {text}
      </Text>
    </View>
  );
}
