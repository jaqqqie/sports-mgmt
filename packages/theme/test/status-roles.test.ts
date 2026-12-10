// 014 T003 [FR-003] [FR-032] Status colour roles (plan D3): ten roles in both palettes, each onStatusX on statusX is a
// declared 4.5:1 text pair, and the tones differ in lightness (not colour alone, spec AS5).
import { describe, expect, it } from "vitest";
import { contrastRatio, REQUIRED_RATIO, relativeLuminance } from "../src/contrast";
import { dark, light, withAccent } from "../src/index";

const TONES = ["Positive", "Warning", "Danger", "Info", "Neutral"] as const;
const roleNames = TONES.flatMap((t) => [`status${t}`, `onStatus${t}`]);
for (const theme of [light, dark]) {
  const colors = theme.color as Record<string, string>;
  describe(`${theme.name} status roles [FR-003]`, () => {
    it("defines all ten roles as hex colours", () => {
      for (const name of roleNames)
        expect(colors[name], name).toMatch(/^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/i);
    });

    for (const tone of TONES) {
      it(`onStatus${tone} on status${tone} is a declared text pair and passes ${REQUIRED_RATIO.text}:1`, () => {
        expect(theme.contrastPairs).toContainEqual({
          fg: `onStatus${tone}`,
          bg: `status${tone}`,
          use: "text",
        });
        expect(
          contrastRatio(colors[`onStatus${tone}`] as string, colors[`status${tone}`] as string),
        ).toBeGreaterThanOrEqual(REQUIRED_RATIO.text);
      });
    }

    it("tones differ in lightness: for each pair of tones, the tints or the text colours differ in luminance by at least 0.05", () => {
      for (let i = 0; i < TONES.length; i++) {
        for (let j = i + 1; j < TONES.length; j++) {
          const a = TONES[i] as string;
          const b = TONES[j] as string;
          const tint = Math.abs(
            relativeLuminance(colors[`status${a}`] as string) -
              relativeLuminance(colors[`status${b}`] as string),
          );
          const text = Math.abs(
            relativeLuminance(colors[`onStatus${a}`] as string) -
              relativeLuminance(colors[`onStatus${b}`] as string),
          );
          expect(Math.max(tint, text), `${a} vs ${b}`).toBeGreaterThanOrEqual(0.05);
        }
      }
    });
  });
}

describe("status roles ignore the org accent (spec edge case, plan D3)", () => {
  it.each([
    [light, "#0C6B66"],
    [light, "#1B58BA"],
    [dark, "#FFC72C"],
    [dark, "#7BAAF0"],
  ])("withAccent leaves every status role of the %# theme alone", (theme, hex) => {
    const before = theme.color as Record<string, string>;
    const after = withAccent(theme, hex).color as Record<string, string>;
    for (const name of roleNames) {
      expect(before[name], name).toBeDefined();
      expect(after[name], name).toBe(before[name]);
    }
  });
});
