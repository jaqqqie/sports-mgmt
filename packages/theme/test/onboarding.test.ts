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

  it("keeps white on the primary button at WCAG AA", () => {
    expect(
      contrastRatio(onboarding.color.onPrimary, onboarding.color.primary),
    ).toBeGreaterThanOrEqual(4.5);
  });
});
