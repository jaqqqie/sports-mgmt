/**
 * 014 T003 [US1] [FR-003] StatusLabel (`@/ui`), plan D3: `<StatusLabel tone text testID? />`, a word on a tint.
 * Tones: positive | warning | danger | info | neutral, mapped to the theme roles statusX / onStatusX.
 * The theme side (ten roles, contrast pairs, differing lightness) is `packages/theme/test/status-roles.test.ts`.
 */
import { describe, expect, it } from "@jest/globals";
import { themeFor } from "@sm/theme";
import type { TestInstance } from "test-renderer";
import { StatusLabel } from "@/ui";
import { styleOf } from "../_support";
import { expectAccessible } from "../a11y";
import { renderApp, VARIANTS } from "../render";

const TONES = [
  ["positive", "Positive", "Current"],
  ["warning", "Warning", "Urgent"],
  ["danger", "Danger", "Cancelled"],
  ["info", "Info", "Upcoming"],
  ["neutral", "Neutral", "Ended"],
] as const;

/** The style value on the element or the nearest ancestor that has it. */
function inherited(n: TestInstance | null, key: string): unknown {
  for (let cur = n; cur; cur = cur.parent) {
    const v = styleOf(cur)[key];
    if (v !== undefined) return v;
  }
  return undefined;
}

describe("[FR-003] StatusLabel icon", () => {
  it("icon draws a hidden SVG beside the word, inside the tint; without it, none", async () => {
    const withIcon = await renderApp(
      <StatusLabel tone="neutral" text="Muted" icon="bell-off" testID="status" />,
    );
    expect(/RNSVG|Svg/i.test(JSON.stringify(withIcon.view.toJSON()))).toBe(true);
    expect(withIcon.view.getByText("Muted")).toBeTruthy();
    const plain = await renderApp(<StatusLabel tone="neutral" text="Muted" />);
    expect(/RNSVG|Svg/i.test(JSON.stringify(plain.view.toJSON()))).toBe(false);
  });
});

describe("[FR-003] StatusLabel tones", () => {
  it.each(TONES)("%s renders its word", async (tone, _role, word) => {
    const r = await renderApp(<StatusLabel tone={tone} text={word} testID="status" />);
    expect(r.view.getByText(word)).toBeTruthy();
    expect(r.queryByTestId("status")).not.toBeNull();
  });

  describe.each(["light", "dark"] as const)("%s", (scheme) => {
    it.each(TONES)(
      "%s: word in onStatus%s on the statusX tint (theme roles, no literals)",
      async (tone, role, word) => {
        const t = themeFor(scheme).color as Record<string, string>;
        const r = await renderApp(<StatusLabel tone={tone} text={word} testID="status" />, {
          scheme,
        });
        expect(inherited(r.view.getByText(word), "color")).toBe(t[`onStatus${role}`]);
        expect(inherited(r.byTestId("status"), "backgroundColor")).toBe(t[`status${role}`]);
      },
    );
  });

  it("the word is the status: it is text, never colour alone", async () => {
    const r = await renderApp(<StatusLabel tone="warning" text="Urgent" />);
    expect(JSON.stringify(r.view.toJSON())).toContain("Urgent");
  });

  it("its text stops growing at 2x (lint floor and canvas rule)", async () => {
    const r = await renderApp(<StatusLabel tone="info" text="New" />);
    expect(r.view.getByText("New").props.maxFontSizeMultiplier).toBeGreaterThanOrEqual(2);
  });
});

describe("[FR-030] StatusLabel passes expectAccessible in every variant", () => {
  for (const v of VARIANTS) {
    it(v.label, async () => {
      await expectAccessible(
        await renderApp(
          <>
            {TONES.map(([tone, , word]) => (
              <StatusLabel key={tone} tone={tone} text={word} />
            ))}
            <StatusLabel tone="neutral" text="Muted" />
          </>,
          { scheme: v.scheme, viewport: v.viewport },
        ),
      );
    });
  }
});
