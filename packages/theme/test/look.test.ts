// 027 [A1] [A2] [A3] Direction G, one light look: type, radii, child colours.
import { describe, expect, it } from "vitest";
import { contrastRatio } from "../src/contrast";
import { childColor, childColors, fontFor, light, type TypeRole } from "../src/index";

const ROLES: TypeRole[] = ["display", "title", "heading", "body", "label", "caption", "time"];

describe("type (A1)", () => {
  it("every role is a bundled Manrope face, and the weight is carried by the face", () => {
    expect(light.font.named).toBe(true);
    for (const role of ROLES) {
      const { fontFamily, fontWeight } = fontFor(light, role);
      expect(fontFamily).toMatch(/^Manrope-(Regular|SemiBold|Bold|ExtraBold)$/);
      expect(fontWeight).toBeUndefined();
    }
  });

  it("titles are 28-34 px, weight 800, tighter tracking", () => {
    for (const role of ["display", "title"] as const) {
      const spec = light.type[role];
      expect(spec.fontSize).toBeGreaterThanOrEqual(28);
      expect(spec.fontSize).toBeLessThanOrEqual(34);
      expect(spec.fontWeight).toBe("800");
      expect(fontFor(light, role).letterSpacing).toBeLessThan(0);
    }
  });
});

describe("radii (A1)", () => {
  it("has the G steps: cards 22, sheets 28, tab bar 34", () => {
    expect([light.radius.card, light.radius.sheet, light.radius.bar]).toEqual([22, 28, 34]);
  });
});

describe("child colours (A3)", () => {
  it("lists six, Leo-blue and Sofia-coral first", () => {
    expect(childColors).toHaveLength(6);
    expect(childColors.slice(0, 2)).toEqual(["#2F5BD3", "#C2412D"]);
  });

  it("white letters read on every one (5:1 or better)", () => {
    for (const c of childColors) expect(contrastRatio("#FFFFFF", c), c).toBeGreaterThanOrEqual(5);
  });

  it("the colour follows the slot and wraps after six", () => {
    expect(childColor(0)).toBe(childColors[0]);
    expect(childColor(5)).toBe(childColors[5]);
    expect(childColor(6)).toBe(childColors[0]);
    expect(childColor(13)).toBe(childColors[1]);
  });
});

describe("glass (028)", () => {
  it("is white at 72% with a white 90% border, and a shadow", () => {
    expect(light.glass.fill).toBe("rgba(255,255,255,0.72)");
    expect(light.glass.border).toBe("rgba(255,255,255,0.9)");
    expect(light.glass.shadow.opacity).toBeGreaterThan(0);
  });
});
