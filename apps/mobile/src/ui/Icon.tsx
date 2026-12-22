import type { ColorRole } from "@sm/theme";
import { View } from "react-native";
import Svg, { Circle, Path, Rect } from "react-native-svg";
import { ICONS, type IconName } from "./icons";
import { type TextTone, TONE_COLOR } from "./Text";
import { useTheme } from "./theme";

const VIEW_BOX = "0 0 24 24";
const STROKE_WIDTH = 1.8;

export type IconProps = {
  name: IconName;
  /** Accessible name. Absent: the icon is decoration and hidden from screen readers. */
  label?: string;
  /** A text colour from the theme (default: body text). */
  tone?: TextTone;
  /** A theme colour role; overrides `tone`. */
  color?: ColorRole;
  /** 16 pt: beside caption text (039). */
  small?: boolean;
  testID?: string;
};

/** A line icon at the theme's icon size, in a theme text colour. */
export function Icon({ name, label, tone = "default", color, small = false, testID }: IconProps) {
  const t = useTheme();
  const colour = t.color[color ?? TONE_COLOR[tone]];
  const size = small ? t.space.lg : t.size.icon;
  const common = {
    stroke: colour,
    strokeWidth: STROKE_WIDTH,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    fill: "none",
  } as const;
  const a11y = label
    ? ({ accessible: true, accessibilityRole: "image", accessibilityLabel: label } as const)
    : ({ accessible: false, importantForAccessibility: "no" } as const);
  return (
    <View testID={testID} {...a11y}>
      <Svg width={size} height={size} viewBox={VIEW_BOX}>
        {ICONS[name].map((shape, i) => {
          const key = `${name}-${i}`;
          if (shape.kind === "path") return <Path key={key} d={shape.d} {...common} />;
          if (shape.kind === "rect") {
            const { kind: _k, ...r } = shape;
            return <Rect key={key} {...r} {...common} />;
          }
          const { kind: _k, ...c } = shape;
          return <Circle key={key} {...c} {...common} />;
        })}
      </Svg>
    </View>
  );
}
