/** 027 [A4] [A6] The screen frame's inset rule: the bottom always, the top only when there is no native header. */
import { describe, expect, it } from "@jest/globals";
import { frameInsets } from "@/ui/frame";

const safe = { top: 59, bottom: 34 };

describe("[027 A4] frameInsets", () => {
  it("a headerless screen keeps the clock clear (top) and the home indicator (bottom)", () => {
    expect(frameInsets(safe, true)).toEqual({ top: 59, bottom: 34 });
  });

  it("a screen under a native header adds no top inset, so no gap under the header", () => {
    expect(frameInsets(safe, false)).toEqual({ top: 0, bottom: 34 });
  });

  it("a screen above the tab bar adds no bottom inset (the bar already clears the home indicator)", () => {
    expect(frameInsets(safe, true, true)).toEqual({ top: 59, bottom: 0 });
    expect(frameInsets(safe, false, true)).toEqual({ top: 0, bottom: 0 });
  });

  it("no safe area (iPad windowed, tests) means no spacing", () => {
    expect(frameInsets({ top: 0, bottom: 0 }, true)).toEqual({ top: 0, bottom: 0 });
  });
});
