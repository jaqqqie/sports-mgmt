// 023 T001 [FR-001] [FR-002] [FR-005] [FR-006] Looks: Scoreboard (default) and Calm (today's values). Plan D1, D3, D5.
import { describe, expect, it } from "vitest";
import { contrastRatio } from "../src/contrast";
import { DEFAULT_LOOK, dark, light, looks, type TypeRole, themeFor } from "../src/index";

const ROLES = [
  "display",
  "title",
  "heading",
  "body",
  "label",
  "caption",
  "time",
] as const satisfies readonly TypeRole[];
const allThemes = Object.values(looks).flatMap((l) => [l.light, l.dark]);

describe("looks set and default (D1)", () => {
  it("has scoreboard and calm, and the default is scoreboard", () => {
    expect(Object.keys(looks).sort()).toEqual(["calm", "scoreboard"]);
    expect(DEFAULT_LOOK).toBe("scoreboard");
  });

  it("themeFor picks the default look, or the look asked for", () => {
    expect(themeFor("light")).toBe(looks.scoreboard.light);
    expect(themeFor("dark")).toBe(looks.scoreboard.dark);
    expect(themeFor(null)).toBe(looks.scoreboard.light);
    expect(themeFor(undefined)).toBe(looks.scoreboard.light);
    expect(themeFor("dark", "calm")).toBe(looks.calm.dark);
    expect(themeFor("light", "calm")).toBe(looks.calm.light);
  });

  it("light and dark exports are the default look's", () => {
    expect(light).toBe(looks[DEFAULT_LOOK].light);
    expect(dark).toBe(looks[DEFAULT_LOOK].dark);
  });

  it("each theme names its look and its mode", () => {
    for (const [name, look] of Object.entries(looks)) {
      expect(look.name).toBe(name);
      expect(look.light.look).toBe(name);
      expect(look.dark.look).toBe(name);
      expect(look.light.name).toBe("light");
      expect(look.dark.name).toBe("dark");
    }
  });
});

describe("Calm keeps today's values (D3: new roles map to accent / onAccent)", () => {
  const { light: cl, dark: cd } = looks.calm;
  it("pins today's hex values", () => {
    expect(cl.color.background).toBe("#F3F5F8");
    expect(cl.color.accent).toBe("#1B58BA");
    expect(cl.color.text).toBe("#121821");
    expect(cd.color.accent).toBe("#7BAAF0");
    expect(cd.color.background).toBe("#0A0E13");
  });
  it("emphasis and onEmphasis are accent and onAccent", () => {
    for (const t of [cl, cd]) {
      expect(t.color.emphasis).toBe(t.color.accent);
      expect(t.color.onEmphasis).toBe(t.color.onAccent);
    }
  });
  it("draws today's sizes and weights, and the system font only", () => {
    expect(cl.font.named).toBe(false);
    expect(Object.values(cl.font.family).every((f) => f === "System")).toBe(true);
    expect(cl.type.display).toMatchObject({ fontSize: 32, lineHeight: 38, fontWeight: "700" });
    expect(cl.type.title).toMatchObject({ fontSize: 24, lineHeight: 30, fontWeight: "700" });
    expect(cl.type.heading).toMatchObject({ fontSize: 20, lineHeight: 26, fontWeight: "600" });
    expect(cl.type.body).toMatchObject({ fontSize: 17, lineHeight: 24, fontWeight: "400" });
    // D5: `time` is the title's size in Calm.
    expect(cl.type.time.fontSize).toBe(24);
    expect(cl.type.time.lineHeight).toBe(30);
    expect(cl.type.time.fontWeight).toBe("700");
  });
});

describe("Scoreboard colours (D3)", () => {
  const { light: sl, dark: sd } = looks.scoreboard;
  it("light", () => {
    expect(sl.color).toMatchObject({
      emphasis: "#0E1A2B",
      onEmphasis: "#FFFFFF",
      onEmphasisMuted: "#9FB0C6",
      emphasisTime: "#C6F432",
      accent: "#0E1A2B",
      onAccent: "#FFFFFF",
      background: "#F4F5F7",
      text: "#0E1A2B",
      statusWarning: "#FFF3DC",
      statusPositive: "#D3EBDC",
    });
  });
  it("dark", () => {
    expect(sd.color).toMatchObject({
      emphasis: "#1F3354",
      onEmphasis: "#FFFFFF",
      onEmphasisMuted: "#B4C2D6",
      emphasisTime: "#C6F432",
      accent: "#E3E9F2",
      onAccent: "#0E1A2B",
      background: "#0A0F17",
    });
  });
  it("the emphasised block no longer shares the buttons' colour", () => {
    expect(sd.color.emphasis).not.toBe(sd.color.accent);
  });
});

describe("every look and mode declares the emphasis pairs (D4)", () => {
  for (const t of allThemes) {
    it(`${t.look} ${t.name}`, () => {
      for (const fg of ["onEmphasis", "onEmphasisMuted", "emphasisTime"] as const)
        expect(t.contrastPairs).toContainEqual({ fg, bg: "emphasis", use: "text" });
      expect(contrastRatio(t.color.onEmphasis, t.color.emphasis)).toBeGreaterThanOrEqual(4.5);
    });
  }
});

describe("type roles and fonts (D5)", () => {
  for (const t of allThemes) {
    describe(`${t.look} ${t.name}`, () => {
      it("has every role, and each role's family key exists", () => {
        for (const role of ROLES) {
          const spec = t.type[role];
          expect(spec, role).toBeDefined();
          expect(spec.fontSize).toBeGreaterThan(0);
          expect(spec.lineHeight).toBeGreaterThanOrEqual(spec.fontSize);
          expect(Object.keys(t.font.family)).toContain(spec.family);
          expect(typeof t.font.family[spec.family]).toBe("string");
        }
      });
      it("font.named is false exactly when every family is System", () => {
        const allSystem = Object.values(t.font.family).every((f) => f === "System");
        expect(t.font.named).toBe(!allSystem);
      });
    });
  }

  it("Scoreboard families and sizes follow the plan's table", () => {
    for (const t of [looks.scoreboard.light, looks.scoreboard.dark]) {
      const fam = (r: TypeRole) => t.font.family[t.type[r].family];
      expect(t.font.named).toBe(true);
      expect(fam("display")).toBe("BarlowCondensed-ExtraBold");
      expect(fam("title")).toBe("BarlowCondensed-Bold");
      expect(fam("heading")).toBe("Inter-Bold");
      expect(fam("body")).toBe("Inter-Regular");
      expect(fam("label")).toBe("Inter-SemiBold");
      expect(fam("caption")).toBe("Inter-Regular");
      expect(fam("time")).toBe("BarlowCondensed-ExtraBold");
      expect([t.type.display.fontSize, t.type.display.lineHeight]).toEqual([34, 36]);
      expect([t.type.title.fontSize, t.type.title.lineHeight]).toEqual([26, 28]);
      expect([t.type.heading.fontSize, t.type.heading.lineHeight]).toEqual([18, 24]);
      expect([t.type.body.fontSize, t.type.body.lineHeight]).toEqual([17, 24]);
      expect([t.type.label.fontSize, t.type.label.lineHeight]).toEqual([15, 20]);
      expect([t.type.caption.fontSize, t.type.caption.lineHeight]).toEqual([13, 18]);
      expect([t.type.time.fontSize, t.type.time.lineHeight]).toEqual([40, 42]);
    }
  });
});
