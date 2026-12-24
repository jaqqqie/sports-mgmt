// Theme tokens (FR-032, FR-030). Contract: specs/001-family-profiles/contracts/theme-tokens.md.
// Colours are defined here and nowhere else. One look, light only: direction G, "Connected feel" (027;
// docs/design/2026-12-connected-feel/HANDOFF.md "Design tokens"). Dark mode is a later feature.
import { contrastRatio, parseHex, REQUIRED_RATIO } from "./contrast";

import { onboarding } from "./onboarding";

export { onboarding } from "./onboarding";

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
/** `card` 22, `sheet` 28 (top corners), `bar` 34 (the floating tab bar). */
export type RadiusStep = "none" | "sm" | "md" | "lg" | "card" | "sheet" | "bar" | "full";
/** `time` (023): the emphasised block's start time. */
export type TypeRole = "display" | "title" | "heading" | "body" | "label" | "caption" | "time";

export interface Theme {
  name: "light";
  /** Set on the sign-in look so shared controls can use that mockup's radii and field labels. */
  look?: "onboarding";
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
      semiBold: string;
      bold: string;
      extraBold: string;
    };
  };
  type: Record<
    TypeRole,
    {
      fontSize: number;
      lineHeight: number;
      fontWeight: "400" | "500" | "600" | "700" | "800";
      family: keyof Theme["font"]["family"];
      /** Letter spacing in em (negative = tighter), applied as `fontSize * tracking`. */
      tracking?: number;
    }
  >;
  size: { minTapTarget: 44; avatar: number; icon: number; hairline: number };
  layout: { maxContentWidth: number; tabletMinWidth: number };
  /**
   * 028: the glass of the floating bar (HANDOFF "Glass"): a white fill at 72%, a 1 px white border, a soft shadow, and the
   * blur behind it (`blur`, in expo-blur intensity 0-100, about CSS blur 20). The solid fallback keeps the border and shadow.
   */
  glass: {
    fill: string;
    border: string;
    blur: number;
    shadow: { color: string; opacity: number; radius: number; offsetY: number; elevation: number };
  };
  contrastPairs: Array<{ fg: ColorRole; bg: ColorRole; use: "text" | "largeText" | "ui" }>;
}

const space: Theme["space"] = { none: 0, xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };
const radius: Theme["radius"] = {
  none: 0,
  sm: 8,
  md: 12,
  lg: 16,
  card: 22,
  sheet: 28,
  bar: 34,
  full: 9999,
};
const size: Theme["size"] = { minTapTarget: 44, avatar: 48, icon: 24, hairline: 1 };
const layout: Theme["layout"] = { maxContentWidth: 560, tabletMinWidth: 768 };

const glass: Theme["glass"] = {
  fill: "rgba(255,255,255,0.72)",
  border: "rgba(255,255,255,0.9)",
  blur: 60,
  shadow: { color: "#14161B", opacity: 0.16, radius: 30, offsetY: 10, elevation: 8 },
};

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
  // A row to sort out is tinted, with ordinary text on it, and warning words also sit on white (039).
  { fg: "text", bg: "statusWarning", use: "text" },
  { fg: "textMuted", bg: "statusWarning", use: "text" },
  { fg: "onStatusWarning", bg: "surface", use: "text" },
  // The emphasised block (023).
  { fg: "onEmphasis", bg: "emphasis", use: "text" },
  { fg: "onEmphasisMuted", bg: "emphasis", use: "text" },
  { fg: "emphasisTime", bg: "emphasis", use: "text" },
];

// Platform default sans ("System" resolves to the OS font in React Native).
const systemFont: Theme["font"] = {
  named: false,
  family: { regular: "System", semiBold: "System", bold: "System", extraBold: "System" },
};

const font: Theme["font"] = {
  named: true,
  family: {
    regular: "Manrope-Regular",
    semiBold: "Manrope-SemiBold",
    bold: "Manrope-Bold",
    extraBold: "Manrope-ExtraBold",
  },
};

// Base sizes for Dynamic Type; primitives scale them (never allowFontScaling={false}). Titles 28-34 / 800, tracking -0.02em.
const type: Theme["type"] = {
  display: {
    fontSize: 34,
    lineHeight: 38,
    fontWeight: "800",
    family: "extraBold",
    tracking: -0.02,
  },
  title: { fontSize: 28, lineHeight: 34, fontWeight: "800", family: "extraBold", tracking: -0.02 },
  heading: { fontSize: 18, lineHeight: 24, fontWeight: "800", family: "extraBold" },
  body: { fontSize: 17, lineHeight: 24, fontWeight: "400", family: "regular" },
  label: { fontSize: 15, lineHeight: 20, fontWeight: "700", family: "bold" },
  caption: { fontSize: 13, lineHeight: 18, fontWeight: "400", family: "regular" },
  time: { fontSize: 44, lineHeight: 46, fontWeight: "800", family: "extraBold", tracking: -0.03 },
};

/** Direction G: warm page, white cards, ink controls; status tints from HANDOFF (cancelled, needs attention, OK). */
export const light: Theme = {
  name: "light",
  color: {
    background: "#F3F1EC",
    surface: "#FFFFFF",
    surfaceRaised: "#FFFFFF",
    text: "#14161B",
    textMuted: "#4A4E57",
    // Darker than HANDOFF's hairlines (#ECEAE4, #D9D6CF) so outline controls keep 3:1 (ui).
    border: "#8A8D96",
    accent: "#14161B",
    onAccent: "#FFFFFF",
    danger: "#B3281A",
    onDanger: "#FFFFFF",
    success: "#1F6B3F",
    focusRing: "#14161B",
    overlay: "#14161B80",
    statusPositive: "#CBE8D6",
    onStatusPositive: "#1F6B3F",
    statusWarning: "#FFF4E6",
    onStatusWarning: "#8A4200",
    statusDanger: "#FBE6E2",
    onStatusDanger: "#9B2C1C",
    statusInfo: "#CFDDFA",
    onStatusInfo: "#1B2F7A",
    statusNeutral: "#ECEAE4",
    onStatusNeutral: "#14161B",
    placeholder: "#8A8D9666",
    emphasis: "#14161B",
    onEmphasis: "#FFFFFF",
    onEmphasisMuted: "#C9CCD4",
    emphasisTime: "#FFFFFF",
  },
  font,
  type,
  space,
  radius,
  size,
  layout,
  glass,
  contrastPairs,
};

/**
 * Sign-in, create-account and verify screens. Same Theme shape as `light`, so Screen, Text, TextField,
 * Button and the other shared controls draw this look without a second set of components.
 * Anton line boxes stay tall enough for the face (see onboarding.type).
 */
export const onboardingTheme: Theme = {
  ...light,
  look: "onboarding",
  color: {
    ...light.color,
    background: onboarding.color.background,
    surface: onboarding.color.surface,
    surfaceRaised: onboarding.color.surface,
    text: onboarding.color.heading,
    textMuted: onboarding.color.muted,
    border: onboarding.color.lineStrong,
    accent: onboarding.color.primary,
    onAccent: onboarding.color.onPrimary,
    danger: onboarding.color.danger,
    focusRing: onboarding.color.primary,
    overlay: onboarding.color.dim,
    placeholder: onboarding.color.subtle,
  },
  font: {
    named: true,
    family: {
      regular: onboarding.font.regular,
      semiBold: onboarding.font.semiBold,
      bold: onboarding.font.bold,
      extraBold: onboarding.font.heading,
    },
  },
  type: {
    ...light.type,
    display: {
      fontSize: onboarding.type.org.fontSize,
      lineHeight: onboarding.type.org.lineHeight,
      fontWeight: "400",
      family: "extraBold",
    },
    title: {
      fontSize: onboarding.type.title.fontSize,
      lineHeight: onboarding.type.title.lineHeight,
      fontWeight: "400",
      family: "extraBold",
    },
    heading: {
      fontSize: onboarding.type.verify.fontSize,
      lineHeight: onboarding.type.verify.lineHeight,
      fontWeight: "400",
      family: "extraBold",
    },
    body: {
      fontSize: 15,
      lineHeight: 22,
      fontWeight: "400",
      family: "regular",
    },
    label: {
      fontSize: onboarding.type.button.fontSize,
      lineHeight: onboarding.type.button.lineHeight,
      fontWeight: "600",
      family: "semiBold",
    },
    caption: {
      fontSize: onboarding.type.legal.fontSize,
      lineHeight: onboarding.type.legal.lineHeight,
      fontWeight: "400",
      family: "regular",
    },
  },
  radius: { ...light.radius, md: onboarding.radius.buttonIos, lg: onboarding.radius.fieldIos },
};

/**
 * Each child's colour, by the order they joined the family (`colorSlot`, from the API). White letters on all six
 * keep at least 5:1 (the theme tests check it). Leo-blue and Sofia-coral are the first two (HANDOFF).
 */
export const childColors: readonly string[] = [
  "#2F5BD3",
  "#C2412D",
  "#1F7A4D",
  "#7A3FB8",
  "#0E7180",
  "#9A5B00",
];

/** The colour for a child's slot: the list repeats after the sixth child. */
export function childColor(slot: number): string {
  const n = childColors.length;
  return childColors[((Math.trunc(slot) % n) + n) % n] as string;
}

/**
 * The font keys a text style takes for a type role: the family always, the weight only when the families are
 * "System" (a named face carries its own weight; setting both can make iOS pick another face, plan D2).
 */
export function fontFor(
  theme: Theme,
  role: TypeRole,
): {
  fontFamily: string;
  fontWeight?: Theme["type"][TypeRole]["fontWeight"];
  letterSpacing?: number;
} {
  const spec = theme.type[role];
  const fontFamily = theme.font.family[spec.family];
  const out = theme.font.named ? { fontFamily } : { fontFamily, fontWeight: spec.fontWeight };
  return spec.tracking === undefined
    ? out
    : { ...out, letterSpacing: Math.round(spec.fontSize * spec.tracking * 100) / 100 };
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
 * The same theme with the platform font in place of the named faces (sizes, weights and colours unchanged).
 * The chat room uses it at the largest text sizes, where Manrope's wider letters stop a post fitting on an iPhone SE
 * (023, user 2026-12-12; release blocker 28). Cached, so `makeStyles` sees one object per theme.
 */
export function withSystemFont(theme: Theme): Theme {
  if (!theme.font.named) return theme;
  let out = systemFontCache.get(theme);
  if (out === undefined) {
    out = { ...theme, font: systemFont };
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
