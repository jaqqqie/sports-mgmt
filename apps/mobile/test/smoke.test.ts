import { describe, expect, it } from "@jest/globals";
import { relationshipLabel } from "@sm/domain";
import { themeFor } from "@sm/theme";

describe("jest setup", () => {
  it("runs", () => {
    expect(1 + 1).toBe(2);
  });
});

describe("workspace packages resolve under jest", () => {
  it("loads @sm/theme and @sm/domain (ESM TypeScript with .js specifiers)", () => {
    expect(themeFor("dark").name).toBe("dark");
    expect(relationshipLabel(null)).toBe("Guardian");
  });
});
