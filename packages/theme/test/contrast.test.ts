import { describe, expect, it } from "vitest";
import { contrastRatio, REQUIRED_RATIO, relativeLuminance } from "../src/contrast";
import { dark, light, looks, themeFor, withAccent } from "../src/index";

const REQUIRED_PAIRS = [
  ["text", "background", "text"],
  ["text", "surface", "text"],
  ["textMuted", "surface", "text"],
  ["onAccent", "accent", "text"],
  ["onDanger", "danger", "text"],
  ["accent", "surface", "ui"],
  ["focusRing", "background", "ui"],
  ["border", "surface", "ui"],
  // 023 D4: the emphasised block's words and time, in every look.
  ["onEmphasis", "emphasis", "text"],
  ["onEmphasisMuted", "emphasis", "text"],
  ["emphasisTime", "emphasis", "text"],
] as const;

// 023: every look x mode, not just the default look.
const ALL_THEMES = Object.values(looks).flatMap((l) => [l.light, l.dark]);

describe("contrast maths [FR-030]", () => {
  it("matches WCAG reference values", () => {
    expect(relativeLuminance("#FFFFFF")).toBeCloseTo(1, 5);
    expect(relativeLuminance("#000000")).toBeCloseTo(0, 5);
    expect(contrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21, 5);
    expect(contrastRatio("#777777", "#FFFFFF")).toBeCloseTo(4.48, 2);
  });
});

for (const theme of ALL_THEMES) {
  describe(`${theme.look} ${theme.name} theme contrast pairs [FR-030] [FR-032]`, () => {
    it("declares every pair the contract requires", () => {
      for (const [fg, bg, use] of REQUIRED_PAIRS) {
        expect(theme.contrastPairs).toContainEqual({ fg, bg, use });
      }
    });

    for (const { fg, bg, use } of theme.contrastPairs) {
      it(`${fg} on ${bg} (${use}) is at least ${REQUIRED_RATIO[use]}`, () => {
        const ratio = contrastRatio(theme.color[fg], theme.color[bg]);
        expect(ratio).toBeGreaterThanOrEqual(REQUIRED_RATIO[use]);
      });
    }

    it("uses hex colours only", () => {
      for (const v of Object.values(theme.color)) {
        expect(v).toMatch(/^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/i);
      }
    });

    it("keeps tap target and font scaling bases sane [FR-030]", () => {
      expect(theme.size.minTapTarget).toBe(44);
      expect(theme.type.body.fontSize).toBeGreaterThanOrEqual(16);
      expect(theme.layout.maxContentWidth).toBeLessThan(theme.layout.tabletMinWidth);
    });
  });
}

describe("themeFor [FR-032]", () => {
  it("maps schemes, null and undefined to light", () => {
    expect(themeFor("dark")).toBe(dark);
    expect(themeFor("light")).toBe(light);
    expect(themeFor(null)).toBe(light);
    expect(themeFor(undefined)).toBe(light);
  });
});

describe("withAccent [FR-032] [FR-030]", () => {
  it("recomputes onAccent to a readable colour and keeps pairs passing, on every look (023)", () => {
    for (const theme of Object.values(looks).flatMap((l) => [l.light, l.dark])) {
      const accents = theme.name === "light" ? ["#0C6B66", "#1B58BA"] : ["#FFC72C", "#7BAAF0"];
      for (const hex of accents) {
        const next = withAccent(theme, hex);
        expect(next.color.accent.toLowerCase()).toBe(hex.toLowerCase());
        expect(contrastRatio(next.color.onAccent, next.color.accent)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("picks dark text on a light accent and white on a dark one", () => {
    expect(withAccent(dark, "#FFC72C").color.onAccent).not.toBe("#FFFFFF");
    expect(withAccent(light, "#0C6B66").color.onAccent).toBe("#FFFFFF");
  });

  it("does not mutate the input theme", () => {
    const before = light.color.accent;
    withAccent(light, "#0C6B66");
    expect(light.color.accent).toBe(before);
  });

  it("throws when the accent breaks a contrast pair", () => {
    expect(() => withAccent(light, "#FFFF00")).toThrow(/Contrast/); // accent/surface ui fails on white
    expect(() => withAccent(dark, "#101820")).toThrow(/Contrast/); // invisible on the dark surface
    expect(() => withAccent(light, "not-a-colour")).toThrow(/Invalid hex/);
  });
});
