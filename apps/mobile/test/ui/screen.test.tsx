/** T033 [FR-030] [FR-032] Screen primitive: centres one column at iPad width (theme-tokens.md Rules). */
import { describe, expect, it } from "@jest/globals";
import { themeFor } from "@sm/theme";
import { Screen, Text } from "@/ui";
import { styleOf } from "../_support";
import { renderApp } from "../render";

describe("[FR-032] Screen", () => {
  it("on a phone the content uses the full width up to maxContentWidth", async () => {
    const r = await renderApp(
      <Screen testID="screen">
        <Text variant="body">Content</Text>
      </Screen>,
      { viewport: "phone" },
    );
    const s = styleOf(r.byTestId("screen-content"));
    const max = themeFor("light").layout.maxContentWidth;
    expect(Number(s.maxWidth)).toBe(max);
  });

  it("at iPad width the one column is centred and no wider than layout.maxContentWidth", async () => {
    const r = await renderApp(
      <Screen testID="screen">
        <Text variant="body">Content</Text>
      </Screen>,
      { viewport: "ipad" },
    );
    const s = styleOf(r.byTestId("screen-content"));
    expect(Number(s.maxWidth)).toBe(themeFor("light").layout.maxContentWidth);
    expect(
      s.alignSelf === "center" || s.marginHorizontal === "auto" || s.marginLeft === "auto",
    ).toBe(true);
    expect(s.width === undefined || s.width === "100%").toBe(true); // no fixed width (Rules)
  });

  it("paints the background token for the scheme, light and dark", async () => {
    for (const scheme of ["light", "dark"] as const) {
      const r = await renderApp(
        <Screen testID="screen">
          <Text variant="body">Content</Text>
        </Screen>,
        { scheme },
      );
      expect(styleOf(r.byTestId("screen")).backgroundColor).toBe(themeFor(scheme).color.background);
    }
  });
});
