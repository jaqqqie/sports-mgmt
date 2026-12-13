// Theme tokens (FR-032, FR-030). Contract: specs/001-family-profiles/contracts/theme-tokens.md.
// Colours are defined here and nowhere else, as named looks (023): Scoreboard (default) and Calm.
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
  | "overlay"
  | "statusPositive"
  | "onStatusPositive"
  | "statusWarning"
  | "onStatusWarning"
  | "statusDanger"
  | "onStatusDanger"
  | "statusInfo"
  | "onStatusInfo"
  | "statusNeutral"
  | "onStatusNeutral"
  | "placeholder"
  // 023: the one emphasised block per screen (Home's banner card, the child's Next up card) and its start time.
  | "emphasis"
  | "onEmphasis"
  | "onEmphasisMuted"
  | "emphasisTime";
export type SpaceStep = "none" | "xs" | "sm" | "md" | "lg" | "xl" | "xxl"; // none = 0
export type RadiusStep = "none" | "sm" | "md" | "lg" | "full";
/** `time` (023): the emphasised block's start time. */
export type TypeRole = "display" | "title" | "heading" | "body" | "label" | "caption" | "time";
/** A named set of light and dark values (023). Users pick none yet; `DEFAULT_LOOK` is what everyone sees. */
export type LookName = "scoreboard" | "calm";

export interface Theme {
  name: "light" | "dark";
  look: LookName;
  color: Record<ColorRole, string>;
  space: Record<SpaceStep, number>;
  radius: Record<RadiusStep, number>;
  /**
   * `named`: the families are exact faces (PostScript names, built into the app: ADR 0023), so text sets no
   * `fontWeight` (the face carries it). `false`: "System" plus the type role's weight.
   */
  font: {
    named: boolean;
    family: {
      regular: string;
      medium: string;
      bold: string;
      condensed: string;
      condensedHeavy: string;
    };
  };
  type: Record<
    TypeRole,
    {
      fontSize: number;
      lineHeight: number;
      fontWeight: "400" | "500" | "600" | "700" | "800";
      family: keyof Theme["font"]["family"];
    }
  >;
  size: { minTapTarget: 44; avatar: number; icon: number; hairline: number };
  layout: { maxContentWidth: number; tabletMinWidth: number };
  contrastPairs: Array<{ fg: ColorRole; bg: ColorRole; use: "text" | "largeText" | "ui" }>;
}

export interface Look {
  name: LookName;
  light: Theme;
  dark: Theme;
}

const space: Theme["space"] = { none: 0, xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };
const radius: Theme["radius"] = { none: 0, sm: 8, md: 12, lg: 16, full: 9999 };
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
  // Status labels (014): a word on a tint; not derived from the org accent.
  { fg: "onStatusPositive", bg: "statusPositive", use: "text" },
  { fg: "onStatusWarning", bg: "statusWarning", use: "text" },
  { fg: "onStatusDanger", bg: "statusDanger", use: "text" },
  { fg: "onStatusInfo", bg: "statusInfo", use: "text" },
  { fg: "onStatusNeutral", bg: "statusNeutral", use: "text" },
  // The emphasised block (023).
  { fg: "onEmphasis", bg: "emphasis", use: "text" },
  { fg: "onEmphasisMuted", bg: "emphasis", use: "text" },
  { fg: "emphasisTime", bg: "emphasis", use: "text" },
];

const shared = { space, radius, size, layout, contrastPairs };

// ---- Calm: direction A "Calm utility", the app's values before 023. ----

// Platform default sans ("System" resolves to the OS font in React Native).
const calmFont: Theme["font"] = {
  named: false,
  family: {
    regular: "System",
    medium: "System",
    bold: "System",
    condensed: "System",
    condensedHeavy: "System",
  },
};
// Base sizes for Dynamic Type; primitives scale them (never allowFontScaling={false}).
const calmType: Theme["type"] = {
  display: { fontSize: 32, lineHeight: 38, fontWeight: "700", family: "bold" },
  title: { fontSize: 24, lineHeight: 30, fontWeight: "700", family: "bold" },
  heading: { fontSize: 20, lineHeight: 26, fontWeight: "600", family: "medium" },
  body: { fontSize: 17, lineHeight: 24, fontWeight: "400", family: "regular" },
  label: { fontSize: 15, lineHeight: 20, fontWeight: "600", family: "medium" },
  caption: { fontSize: 13, lineHeight: 18, fontWeight: "400", family: "regular" },
  time: { fontSize: 24, lineHeight: 30, fontWeight: "700", family: "bold" },
};

const calmLight: Theme = {
  name: "light",
  look: "calm",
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
    statusPositive: "#D3EBDC",
    onStatusPositive: "#145C35",
    statusWarning: "#FFF3DC",
    onStatusWarning: "#7A4100",
    statusDanger: "#F5CFCB",
    onStatusDanger: "#9A1C13",
    statusInfo: "#E4EDFB",
    onStatusInfo: "#1747A0",
    statusNeutral: "#E3E7ED",
    onStatusNeutral: "#121821",
    placeholder: "#76818F66",
    emphasis: "#1B58BA",
    onEmphasis: "#FFFFFF",
    onEmphasisMuted: "#FFFFFF",
    emphasisTime: "#FFFFFF",
  },
  font: calmFont,
  type: calmType,
  ...shared,
};

// Ground from direction B's dark; calm blue accent family from direction A (lightened for dark).
const calmDark: Theme = {
  name: "dark",
  look: "calm",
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
    statusPositive: "#173A28",
    onStatusPositive: "#8FE0B0",
    statusWarning: "#4A3510",
    onStatusWarning: "#FFDFA8",
    statusDanger: "#4A1D1A",
    onStatusDanger: "#FF9C92",
    statusInfo: "#1C3560",
    onStatusInfo: "#A9C8F7",
    statusNeutral: "#2A323D",
    onStatusNeutral: "#D5DBE3",
    placeholder: "#8794A566",
    emphasis: "#7BAAF0",
    onEmphasis: "#0A0E13",
    onEmphasisMuted: "#0A0E13",
    emphasisTime: "#0A0E13",
  },
  font: calmFont,
  type: calmType,
  ...shared,
};

// ---- Scoreboard, toned down (023): the design canvas's sections 7–8. Navy ink and controls, one navy block per
// screen with its start time in lime; Barlow Condensed for page titles and times, Inter for the rest. ----

const scoreboardFont: Theme["font"] = {
  named: true,
  family: {
    regular: "Inter-Regular",
    medium: "Inter-SemiBold",
    bold: "Inter-Bold",
    condensed: "BarlowCondensed-Bold",
    condensedHeavy: "BarlowCondensed-ExtraBold",
  },
};
const scoreboardType: Theme["type"] = {
  display: { fontSize: 34, lineHeight: 36, fontWeight: "800", family: "condensedHeavy" },
  title: { fontSize: 26, lineHeight: 28, fontWeight: "700", family: "condensed" },
  // Section headings are Inter on the canvas (owner, plan gate 2026-12-12).
  heading: { fontSize: 18, lineHeight: 24, fontWeight: "700", family: "bold" },
  body: { fontSize: 17, lineHeight: 24, fontWeight: "400", family: "regular" },
  label: { fontSize: 15, lineHeight: 20, fontWeight: "600", family: "medium" },
  caption: { fontSize: 13, lineHeight: 18, fontWeight: "400", family: "regular" },
  time: { fontSize: 40, lineHeight: 42, fontWeight: "800", family: "condensedHeavy" },
};

const scoreboardLight: Theme = {
  name: "light",
  look: "scoreboard",
  color: {
    background: "#F4F5F7",
    surface: "#FFFFFF",
    surfaceRaised: "#FFFFFF",
    text: "#0E1A2B",
    textMuted: "#4A5668",
    // Darker than the canvas's divider grey so outline controls keep 3:1 (ui).
    border: "#7A8494",
    accent: "#0E1A2B",
    onAccent: "#FFFFFF",
    danger: "#B42318",
    onDanger: "#FFFFFF",
    success: "#1A7A46",
    focusRing: "#0E1A2B",
    overlay: "#0A0E1480",
    statusPositive: "#D3EBDC",
    onStatusPositive: "#145C35",
    statusWarning: "#FFF3DC",
    onStatusWarning: "#7A4100",
    statusDanger: "#F5CFCB",
    onStatusDanger: "#9A1C13",
    statusInfo: "#E4EDFB",
    onStatusInfo: "#1747A0",
    statusNeutral: "#E3E7ED",
    onStatusNeutral: "#0E1A2B",
    placeholder: "#7A849466",
    emphasis: "#0E1A2B",
    onEmphasis: "#FFFFFF",
    onEmphasisMuted: "#9FB0C6",
    emphasisTime: "#C6F432",
  },
  font: scoreboardFont,
  type: scoreboardType,
  ...shared,
};

// No dark boards on the canvas: a near-black page, raised dark surfaces, pale controls, and the navy block lifted
// so it stands apart from the page; lime stays the time.
const scoreboardDark: Theme = {
  name: "dark",
  look: "scoreboard",
  color: {
    background: "#0A0F17",
    surface: "#131B27",
    surfaceRaised: "#1B2533",
    text: "#F2F4F7",
    textMuted: "#A9B4C2",
    border: "#7D8899",
    accent: "#E3E9F2",
    onAccent: "#0E1A2B",
    danger: "#FF9087",
    onDanger: "#0A0E13",
    success: "#5FCB8B",
    focusRing: "#E3E9F2",
    overlay: "#000000A6",
    statusPositive: "#173A28",
    onStatusPositive: "#8FE0B0",
    statusWarning: "#4A3510",
    onStatusWarning: "#FFDFA8",
    statusDanger: "#4A1D1A",
    onStatusDanger: "#FF9C92",
    statusInfo: "#1C3560",
    onStatusInfo: "#A9C8F7",
    statusNeutral: "#2A323D",
    onStatusNeutral: "#D5DBE3",
    placeholder: "#7D889966",
    emphasis: "#1F3354",
    onEmphasis: "#FFFFFF",
    onEmphasisMuted: "#B4C2D6",
    emphasisTime: "#C6F432",
  },
  font: scoreboardFont,
  type: scoreboardType,
  ...shared,
};

export const looks: Record<LookName, Look> = {
  scoreboard: { name: "scoreboard", light: scoreboardLight, dark: scoreboardDark },
  calm: { name: "calm", light: calmLight, dark: calmDark },
};

/** The look everyone sees (023). Switching it is this one line. */
export const DEFAULT_LOOK: LookName = "scoreboard";

export const light: Theme = looks[DEFAULT_LOOK].light;
export const dark: Theme = looks[DEFAULT_LOOK].dark;

export function themeFor(
  scheme: "light" | "dark" | null | undefined,
  look: LookName = DEFAULT_LOOK,
): Theme {
  return scheme === "dark" ? looks[look].dark : looks[look].light;
}

/**
 * The font keys a text style takes for a type role: the family always, the weight only when the look's families are
 * "System" (a named face carries its own weight; setting both can make iOS pick another face, plan D2).
 */
export function fontFor(
  theme: Theme,
  role: TypeRole,
): { fontFamily: string; fontWeight?: Theme["type"][TypeRole]["fontWeight"] } {
  const spec = theme.type[role];
  const fontFamily = theme.font.family[spec.family];
  return theme.font.named ? { fontFamily } : { fontFamily, fontWeight: spec.fontWeight };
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

const systemFontCache = new WeakMap<Theme, Theme>();

/**
 * The same theme with the platform font in place of the look's named faces (sizes, weights and colours unchanged).
 * The chat room uses it at the largest text sizes, where Inter's wider letters stop a post fitting on an iPhone SE
 * (023, user 2026-12-12; release blocker 28). Cached, so `makeStyles` sees one object per theme.
 */
export function withSystemFont(theme: Theme): Theme {
  if (!theme.font.named) return theme;
  let out = systemFontCache.get(theme);
  if (out === undefined) {
    out = { ...theme, font: calmFont };
    systemFontCache.set(theme, out);
  }
  return out;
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
