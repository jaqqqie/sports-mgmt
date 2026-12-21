/** 027 [A4] [A6] The screen frame's inset rule: the bottom always, the top only when there is no native header. */
import { describe, expect, it } from "@jest/globals";
import { frameInsets, TAB_BAR_CONTENT_GAP, tabBarBottomOffset } from "@/ui/frame";

const safe = { top: 59, bottom: 34 };

describe("[027 A4] frameInsets", () => {
  it("a headerless screen keeps the clock clear (top) and the home indicator (bottom)", () => {
    expect(frameInsets(safe, true)).toEqual({ top: 59, bottom: 34, contentBottom: 0 });
  });

  it("a screen under a native header adds no top inset, so no gap under the header", () => {
    expect(frameInsets(safe, false)).toEqual({ top: 0, bottom: 34, contentBottom: 0 });
  });

  it("[028 A3] a screen above the floating bar keeps the bar, its offset and a gap clear at the bottom", () => {
    const clearance = 64 + tabBarBottomOffset(34);
    // The frame pads nothing at the bottom (content scrolls under the bar); the clearance is the end of the scrolling content.
    expect(frameInsets(safe, true, clearance)).toEqual({
      top: 59,
      bottom: 0,
      contentBottom: clearance + TAB_BAR_CONTENT_GAP,
    });
    expect(frameInsets(safe, false, clearance).contentBottom).toBeGreaterThan(clearance);
  });

  it("[028 A1] the bar sits 26 pt up, or at the home indicator when that is taller", () => {
    expect(tabBarBottomOffset(0)).toBe(26);
    expect(tabBarBottomOffset(20)).toBe(26);
    expect(tabBarBottomOffset(34)).toBe(34);
  });

  it("no safe area (iPad windowed, tests) means no spacing", () => {
    expect(frameInsets({ top: 0, bottom: 0 }, true)).toEqual({
      top: 0,
      bottom: 0,
      contentBottom: 0,
    });
  });
});
