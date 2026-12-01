/** T033 [FR-030] [FR-032] Text and Heading primitives; Dynamic Type must never be disabled. */
import { describe, expect, it } from "@jest/globals";
import { themeFor } from "@sm/theme";
import { Heading, Text } from "@/ui";
import { styleOf } from "../_support";
import { renderApp } from "../render";

describe("[FR-032] Text maps variant to theme type tokens", () => {
  it.each(["display", "title", "heading", "body", "label", "caption"] as const)(
    "variant %s uses that role's font size and line height from the theme (light and dark)",
    async (variant) => {
      for (const scheme of ["light", "dark"] as const) {
        const t = themeFor(scheme);
        const r = await renderApp(<Text variant={variant}>Sample</Text>, { scheme });
        const s = styleOf(r.view.getByText("Sample"));
        expect(s.fontSize).toBe(t.type[variant].fontSize);
        expect(s.lineHeight).toBe(t.type[variant].lineHeight);
        expect(s.color).toBe(t.color.text);
      }
    },
  );

  it("muted text uses textMuted", async () => {
    const r = await renderApp(
      <Text variant="caption" tone="muted">
        Hint
      </Text>,
    );
    expect(styleOf(r.view.getByText("Hint")).color).toBe(themeFor("light").color.textMuted);
  });
});

describe("[FR-030] Dynamic Type", () => {
  it("Text scales with the user's font size: never allowFontScaling=false, maxFontSizeMultiplier >= 2", async () => {
    const r = await renderApp(<Text variant="body">Scales</Text>, { fontScale: 2 });
    const node = r.view.getByText("Scales");
    expect(node.props.allowFontScaling).not.toBe(false);
    if (node.props.maxFontSizeMultiplier !== undefined) {
      expect(node.props.maxFontSizeMultiplier).toBeGreaterThanOrEqual(2);
    }
  });
});

describe("[FR-030] Heading", () => {
  it("is announced as a header", async () => {
    const r = await renderApp(<Heading>Kids</Heading>);
    const h = r.view.getByRole("header", { name: "Kids" });
    expect(h).toBeTruthy();
  });
});
