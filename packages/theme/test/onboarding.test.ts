import { describe, expect, it } from "vitest";
import { contrastRatio } from "../src/contrast";
import { onboarding } from "../src/onboarding";

describe("onboarding look", () => {
  it("uses the approved brand colours", () => {
    expect(onboarding.color.primary).toBe("#0069FD");
    expect(onboarding.color.accent).toBe("#0084FF");
    expect(onboarding.color.navy).toBe("#081426");
    expect(onboarding.font.heading).toBe("Anton-Regular");
    expect(onboarding.font.regular).toBe("Inter-Regular");
  });

  it("gives Anton headings a line box tall enough for the face", () => {
    // Anton-Regular: usWinAscent 2876, usWinDescent 674, unitsPerEm 2048.
    const antonLine = 3550 / 2048;
    for (const role of [
      onboarding.type.org,
      onboarding.type.title,
      onboarding.type.verify,
      onboarding.type.sheetTitle,
    ]) {
      expect(role.lineHeight).toBeGreaterThanOrEqual(Math.ceil(role.fontSize * antonLine));
    }
  });

  it("keeps white on the primary button at WCAG AA", () => {
    expect(
      contrastRatio(onboarding.color.onPrimary, onboarding.color.primary),
    ).toBeGreaterThanOrEqual(4.5);
  });
});
