/**
 * 014 T001 [US1] [FR-007] Icon (`@/ui`): plan D1. One component over our own `react-native-svg` paths.
 * Props this file pins: `name` (one of ICON_NAMES), `label?` (accessible name; absent = decorative), `tone?` (a TextTone,
 * default "default"), `testID?`. Size is `theme.size.icon`; colour is a theme text tone (never a literal).
 * Also proves react-native-svg renders under jest-expo (plan Risks): if this file needs more than a
 * `transformIgnorePatterns` entry, stop and report (task T007).
 */
import { describe, expect, it } from "@jest/globals";
import { themeFor } from "@sm/theme";
import { processColor } from "react-native";
import type { TestInstance } from "test-renderer";
import { Icon } from "@/ui";
import { expectAccessible } from "../a11y";
import { renderApp, VARIANTS } from "../render";

// Plan D1 "Names": the 8 glyph icons of today's IconButton, bell-off, and slice b's tab and bell icons.
const ICON_NAMES = [
  "chevron",
  "back",
  "close",
  "add",
  "check",
  "share",
  "copy",
  "more",
  "bell-off",
  "home",
  "schedule",
  "chat",
  "family",
  "manage",
  "bell",
] as const;

const hiddenFromAccessibility = (n: TestInstance | null): boolean => {
  for (let cur = n; cur; cur = cur.parent) {
    const p = cur.props;
    if (
      p.accessibilityElementsHidden === true ||
      p["aria-hidden"] === true ||
      p.importantForAccessibility === "no-hide-descendants" ||
      p.accessible === false
    )
      return true;
  }
  return false;
};

/** The tree as text, to look for a colour or size without knowing which svg element carries it. */
const dump = (r: Awaited<ReturnType<typeof renderApp>>) => JSON.stringify(r.view.toJSON());
const hasColour = (json: string, hex: string) => {
  // react-native-svg may pass the string or the processed number to the native view.
  const processed = processColor(hex);
  return (
    json.toLowerCase().includes(hex.toLowerCase()) ||
    (typeof processed === "number" && json.includes(String(processed)))
  );
};

describe("[FR-007] Icon names", () => {
  it.each(ICON_NAMES)("renders %s", async (name) => {
    const r = await renderApp(<Icon name={name} testID="icon" />);
    expect(r.queryByTestId("icon")).not.toBeNull();
  });

  it("each name draws something different (a distinct shape per name)", async () => {
    const seen = new Map<string, string>();
    for (const name of ICON_NAMES) {
      const r = await renderApp(<Icon name={name} testID="icon" />);
      const shape = dump(r);
      const twin = seen.get(shape);
      expect(twin ? `${name} is drawn like ${twin}` : null).toBeNull();
      seen.set(shape, name);
    }
  });
});

describe("[FR-007] Icon accessibility", () => {
  it("without a label it is hidden from accessibility (decoration)", async () => {
    const r = await renderApp(<Icon name="chevron" testID="icon" />);
    expect(hiddenFromAccessibility(r.byTestId("icon"))).toBe(true);
  });

  it("with a label it is found by that label and not hidden", async () => {
    const r = await renderApp(<Icon name="bell-off" label="Muted" testID="icon" />);
    expect(r.view.getByLabelText("Muted")).toBeTruthy();
    expect(hiddenFromAccessibility(r.byTestId("icon"))).toBe(false);
  });
});

describe("[FR-007] [FR-032] Icon size and colour come from the theme", () => {
  it.each(VARIANTS.map((v) => v.scheme).filter((s, i, a) => a.indexOf(s) === i))(
    "%s: theme icon size and the default text colour",
    async (scheme) => {
      const t = themeFor(scheme);
      const json = dump(await renderApp(<Icon name="add" testID="icon" />, { scheme }));
      expect(json).toContain(String(t.size.icon));
      expect(hasColour(json, t.color.text)).toBe(true);
    },
  );

  it.each(["light", "dark"] as const)("%s: tone muted uses textMuted, not text", async (scheme) => {
    const t = themeFor(scheme);
    const json = dump(await renderApp(<Icon name="add" tone="muted" testID="icon" />, { scheme }));
    expect(hasColour(json, t.color.textMuted)).toBe(true);
    expect(hasColour(json, t.color.text)).toBe(false);
  });

  it("scales with nothing but the theme: no size prop, the rendered size is size.icon", async () => {
    const t = themeFor("light");
    const json = dump(await renderApp(<Icon name="close" testID="icon" />));
    // 24 per plan D1 (24x24 canvas); the theme value is what the test reads.
    expect(t.size.icon).toBe(24);
    expect(json).toMatch(/"width":"?24"?/);
  });
});

describe("[FR-030] Icon passes expectAccessible in every variant", () => {
  for (const v of VARIANTS) {
    it(v.label, async () => {
      await expectAccessible(
        await renderApp(<Icon name="bell-off" label="Muted" />, {
          scheme: v.scheme,
          viewport: v.viewport,
        }),
      );
    });
  }
});
