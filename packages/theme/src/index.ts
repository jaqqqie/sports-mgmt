// Theme tokens (FR-032, FR-030). Contract: specs/001-family-profiles/contracts/theme-tokens.md.
// Values are provisional (direction A "Calm utility"); colours are defined here and nowhere else.
import { contrastRatio, parseHex, REQUIRED_RATIO } from "./contrast";

export type ColorRole =
  | "background"
  | "surface"
  | "surfaceRaised"
  | "text"
  | "textMuted"
  | "border"
  | "accent"
  | "onAccent"
  | "danger"
  | "onDanger"
  | "success"
  | "focusRing"
  | "overlay";
export type SpaceStep = "none" | "xs" | "sm" | "md" | "lg" | "xl" | "xxl"; // none = 0
export type RadiusStep = "none" | "sm" | "md" | "lg" | "full";
export type TypeRole = "display" | "title" | "heading" | "body" | "label" | "caption";

export interface Theme {
  name: "light" | "dark";
  color: Record<ColorRole, string>;
  space: Record<SpaceStep, number>;
  radius: Record<RadiusStep, number>;
  font: { family: { regular: string; medium: string; bold: string } };
  type: Record<
    TypeRole,
    {
      fontSize: number;
      lineHeight: number;
      fontWeight: "400" | "500" | "600" | "700";
      family: keyof Theme["font"]["family"];
    }
  >;
  size: { minTapTarget: 44; avatar: number; icon: number; hairline: number };
  layout: { maxContentWidth: number; tabletMinWidth: number };
  contrastPairs: Array<{ fg: ColorRole; bg: ColorRole; use: "text" | "largeText" | "ui" }>;
}

const space: Theme["space"] = { none: 0, xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };
const radius: Theme["radius"] = { none: 0, sm: 8, md: 12, lg: 16, full: 9999 };
// Platform default sans until a font is chosen ("System" resolves to the OS font in React Native).
const font: Theme["font"] = { family: { regular: "System", medium: "System", bold: "System" } };
// Base sizes for Dynamic Type; primitives scale them (never allowFontScaling={false}).
const type: Theme["type"] = {
  display: { fontSize: 32, lineHeight: 38, fontWeight: "700", family: "bold" },
  title: { fontSize: 24, lineHeight: 30, fontWeight: "700", family: "bold" },
  heading: { fontSize: 20, lineHeight: 26, fontWeight: "600", family: "medium" },
  body: { fontSize: 17, lineHeight: 24, fontWeight: "400", family: "regular" },
  label: { fontSize: 15, lineHeight: 20, fontWeight: "600", family: "medium" },
  caption: { fontSize: 13, lineHeight: 18, fontWeight: "400", family: "regular" },
};
const size: Theme["size"] = { minTapTarget: 44, avatar: 48, icon: 24, hairline: 1 };
const layout: Theme["layout"] = { maxContentWidth: 560, tabletMinWidth: 768 };

const contrastPairs: Theme["contrastPairs"] = [
  { fg: "text", bg: "background", use: "text" },
  { fg: "text", bg: "surface", use: "text" },
  { fg: "text", bg: "surfaceRaised", use: "text" },
  { fg: "textMuted", bg: "background", use: "text" },
  { fg: "textMuted", bg: "surface", use: "text" },
  { fg: "textMuted", bg: "surfaceRaised", use: "text" },
  { fg: "onAccent", bg: "accent", use: "text" },
  { fg: "onDanger", bg: "danger", use: "text" },
  { fg: "danger", bg: "surface", use: "text" },
  { fg: "accent", bg: "surface", use: "ui" },
  { fg: "success", bg: "surface", use: "ui" },
  { fg: "focusRing", bg: "background", use: "ui" },
  { fg: "border", bg: "surface", use: "ui" },
];

export const light: Theme = {
  name: "light",
  color: {
    background: "#F3F5F8",
    surface: "#FFFFFF",
    surfaceRaised: "#FFFFFF",
    text: "#121821",
    textMuted: "#434D5C",
    border: "#76818F",
    accent: "#1B58BA",
    onAccent: "#FFFFFF",
    danger: "#B42318",
    onDanger: "#FFFFFF",
    success: "#1A7A46",
    focusRing: "#1B58BA",
    overlay: "#0A0E1480",
  },
  space,
  radius,
  font,
  type,
  size,
  layout,
  contrastPairs,
};

// Ground from direction B's dark; calm blue accent family from direction A (lightened for dark).
export const dark: Theme = {
  name: "dark",
  color: {
    background: "#0A0E13",
    surface: "#151B23",
    surfaceRaised: "#1E2630",
    text: "#F3F5F7",
    textMuted: "#A9B4C2",
    border: "#8794A5",
    accent: "#7BAAF0",
    onAccent: "#0A0E13",
    danger: "#FF9087",
    onDanger: "#0A0E13",
    success: "#5FCB8B",
    focusRing: "#7BAAF0",
    overlay: "#000000A6",
  },
  space,
  radius,
  font,
  type,
  size,
  layout,
  contrastPairs,
};

export function themeFor(scheme: "light" | "dark" | null | undefined): Theme {
  return scheme === "dark" ? dark : light;
}

/** Throws if any declared pair in the theme is below its required ratio. */
function assertContrast(theme: Theme): void {
  for (const { fg, bg, use } of theme.contrastPairs) {
    const ratio = contrastRatio(theme.color[fg], theme.color[bg]);
    if (ratio < REQUIRED_RATIO[use]) {
      throw new Error(
        `Contrast ${fg}/${bg} (${use}) is ${ratio.toFixed(2)}, needs ${REQUIRED_RATIO[use]} in ${theme.name} theme`,
      );
    }
  }
}

/** Per-org accent: recomputes onAccent (white or near-black, whichever reads better), follows the
 * focus ring, and throws if any contrast pair then fails. */
export function withAccent(theme: Theme, accentHex: string): Theme {
  parseHex(accentHex); // validates
  const accent = accentHex.toUpperCase();
  const white = "#FFFFFF";
  const ink = "#0A0E13";
  const onAccent = contrastRatio(white, accent) >= contrastRatio(ink, accent) ? white : ink;
  const next: Theme = {
    ...theme,
    color: { ...theme.color, accent, onAccent, focusRing: accent },
  };
  assertContrast(next);
  return next;
}
