/** 023 T003 [FR-005] Text sets `fontFamily` from the look's type role; `fontWeight` only when the look's fonts are not named (Calm). */
import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { looks, themeFor } from "@sm/theme";
import { Text } from "@/ui";
import { styleOf } from "../_support";
import { renderApp } from "../render";

// ThemeProvider takes only a scheme (it calls `themeFor(scheme)`), so to draw under Calm this file mocks `themeFor` to read
// `mockLook` at call time; the default (Scoreboard) is the real one. `looks` and the rest stay real.
let mockLook: "scoreboard" | "calm" = "scoreboard";
jest.mock("@sm/theme", () => {
  const actual = jest.requireActual<typeof import("@sm/theme")>("@sm/theme");
  return {
    ...actual,
    themeFor: (scheme: "light" | "dark" | null | undefined) => actual.themeFor(scheme, mockLook),
  };
});
afterEach(() => {
  mockLook = "scoreboard";
});

const VARIANTS = ["display", "title", "heading", "body", "label", "caption", "time"] as const;

describe("[FR-005] Scoreboard (the default): the face carries the weight", () => {
  it.each(VARIANTS)("variant %s: fontFamily from the type role, no fontWeight", async (variant) => {
    for (const scheme of ["light", "dark"] as const) {
      const t = themeFor(scheme);
      expect(t.look).toBe("scoreboard");
      expect(t.font.named).toBe(true);
      const r = await renderApp(<Text variant={variant}>Sample</Text>, { scheme });
      const s = styleOf(r.view.getByText("Sample"));
      expect(s.fontFamily).toBe(t.font.family[t.type[variant].family]);
      expect(s.fontFamily).not.toBe("System");
      expect(s.fontWeight).toBeUndefined();
      expect(s.fontSize).toBe(t.type[variant].fontSize);
    }
  });
});

describe("[FR-005] Calm: the system font with the role's weight", () => {
  it.each(VARIANTS)("variant %s", async (variant) => {
    mockLook = "calm";
    for (const scheme of ["light", "dark"] as const) {
      const t = looks.calm[scheme];
      const r = await renderApp(<Text variant={variant}>Sample</Text>, { scheme });
      const s = styleOf(r.view.getByText("Sample"));
      expect(s.fontFamily).toBe("System");
      expect(s.fontWeight).toBe(t.type[variant].fontWeight);
    }
  });
});
