/** 027 [A3] ChildMark: a fixed colour by the API's slot, the name's first letter, hidden from assistive tech. */
import { describe, expect, it } from "@jest/globals";
import { childColor, childColors } from "@sm/theme";
import { ChildMark } from "@/ui";
import { childLetter } from "@/ui/ChildMark";
import { styleOf } from "../_support";
import { renderApp } from "../render";

describe("[027 A3] child colour and letter", () => {
  it("takes the colour from the slot, in order, and wraps after the sixth", async () => {
    for (const slot of [0, 1, 5, 6, 7, 13]) {
      const r = await renderApp(<ChildMark name="Leo" colorSlot={slot} testID="mark" />);
      expect(
        styleOf(r.view.getByTestId("mark", { includeHiddenElements: true })).backgroundColor,
      ).toBe(childColors[slot % childColors.length]);
      expect(childColor(slot)).toBe(childColors[slot % childColors.length]);
    }
  });

  it("shows the first letter of the name, capitalised", () => {
    expect(childLetter("Leo")).toBe("L");
    expect(childLetter("  sofia")).toBe("S");
    expect(childLetter("")).toBe("");
  });

  it("is decorative: hidden from screen readers, the name beside it is what they read", async () => {
    const r = await renderApp(<ChildMark name="Leo" colorSlot={0} testID="mark" />);
    const props = r.view.getByTestId("mark", { includeHiddenElements: true }).props;
    expect(props.accessible).not.toBe(true);
    expect(props.accessibilityElementsHidden).toBe(true);
    expect(props.importantForAccessibility).toBe("no-hide-descendants");
  });
});
