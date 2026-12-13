/** 023 retro: the phone-test build can draw in another look (E2E_LOOK → EXPO_PUBLIC_LOOK) for an A/B of a failing flow. */
import { describe, expect, it } from "@jest/globals";
import { DEFAULT_LOOK } from "@sm/theme";
import { lookFrom } from "@/ui/theme";

describe("[023 retro] lookFrom", () => {
  it("names a look: that look", () => {
    expect(lookFrom("calm")).toBe("calm");
    expect(lookFrom("scoreboard")).toBe("scoreboard");
  });
  it("unset, empty or unknown: the default look", () => {
    expect(lookFrom(undefined)).toBe(DEFAULT_LOOK);
    expect(lookFrom("")).toBe(DEFAULT_LOOK);
    expect(lookFrom("neon")).toBe(DEFAULT_LOOK);
    expect(lookFrom("toString")).toBe(DEFAULT_LOOK);
  });
});
