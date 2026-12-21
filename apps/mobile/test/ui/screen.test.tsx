/** T033 [FR-030] [FR-032] Screen primitive: centres one column at iPad width (theme-tokens.md Rules). */
import { describe, expect, it } from "@jest/globals";
import { light } from "@sm/theme";
import { Screen, Text } from "@/ui";
import { styleOf } from "../_support";
import { renderApp } from "../render";
import { findAll } from "../schedules-support";

describe("[FR-032] Screen", () => {
  it("on a phone the content uses the full width up to maxContentWidth", async () => {
    const r = await renderApp(
      <Screen testID="screen">
        <Text variant="body">Content</Text>
      </Screen>,
      { viewport: "phone" },
    );
    const s = styleOf(r.byTestId("screen-content"));
    const max = light.layout.maxContentWidth;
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
    expect(Number(s.maxWidth)).toBe(light.layout.maxContentWidth);
    expect(
      s.alignSelf === "center" || s.marginHorizontal === "auto" || s.marginLeft === "auto",
    ).toBe(true);
    expect(s.width === undefined || s.width === "100%").toBe(true); // no fixed width (Rules)
  });

  it("paints the background token", async () => {
    const r = await renderApp(
      <Screen testID="screen">
        <Text variant="body">Content</Text>
      </Screen>,
    );
    expect(styleOf(r.byTestId("screen")).backgroundColor).toBe(light.color.background);
  });

  it("[027 A4 A5] a scrolling screen sets its own insets (no automatic adjustment) and paints the page colour on the scroll view, so over-scroll shows no blank band", async () => {
    const r = await renderApp(
      <Screen scroll testID="screen">
        <Text variant="body">Content</Text>
      </Screen>,
    );
    const [scroll] = findAll(r.byTestId("screen"), (n) => n.type === "RCTScrollView");
    if (!scroll) throw new Error("no scroll view");
    expect(scroll.props.contentInsetAdjustmentBehavior).toBe("never");
    expect(styleOf(scroll).backgroundColor).toBe(light.color.background);
  });
});
