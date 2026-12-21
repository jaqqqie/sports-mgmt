import { describe, expect, it } from "vitest";
import { contrastRatio, REQUIRED_RATIO, relativeLuminance } from "../src/contrast";
import { light, withAccent } from "../src/index";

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

const ALL_THEMES = [light];

describe("contrast maths [FR-030]", () => {
  it("matches WCAG reference values", () => {
    expect(relativeLuminance("#FFFFFF")).toBeCloseTo(1, 5);
    expect(relativeLuminance("#000000")).toBeCloseTo(0, 5);
    expect(contrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21, 5);
    expect(contrastRatio("#777777", "#FFFFFF")).toBeCloseTo(4.48, 2);
  });
});

for (const theme of ALL_THEMES) {
  describe(`${theme.name} theme contrast pairs [FR-030] [FR-032]`, () => {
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

describe("withAccent [FR-032] [FR-030]", () => {
  it("recomputes onAccent to a readable colour and keeps pairs passing", () => {
    for (const hex of ["#0C6B66", "#1B58BA"]) {
      const next = withAccent(light, hex);
      expect(next.color.accent.toLowerCase()).toBe(hex.toLowerCase());
      expect(contrastRatio(next.color.onAccent, next.color.accent)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("picks white on a dark accent", () => {
    expect(withAccent(light, "#0C6B66").color.onAccent).toBe("#FFFFFF");
  });

  it("does not mutate the input theme", () => {
    const before = light.color.accent;
    withAccent(light, "#0C6B66");
    expect(light.color.accent).toBe(before);
  });

  it("throws when the accent breaks a contrast pair", () => {
    expect(() => withAccent(light, "#FFFF00")).toThrow(/Contrast/); // accent/surface ui fails on white
    expect(() => withAccent(light, "not-a-colour")).toThrow(/Invalid hex/);
  });
});
