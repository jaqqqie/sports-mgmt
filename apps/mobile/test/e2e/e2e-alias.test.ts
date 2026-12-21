/** [R10] Test-only code is never in a non-e2e bundle: `@/e2e/session-link` and the other swapped modules map by APP_VARIANT. */
import { describe, expect, it, jest } from "@jest/globals";

const { resolveE2eAlias } = jest.requireActual("../../metro.e2e-alias") as {
  resolveE2eAlias: (name: string, variant: string | undefined) => string | null;
};
const SESSION = "@/e2e/session-link";
const fs = jest.requireActual("node:fs") as { readFileSync(p: string, enc: "utf8"): string };
const read = (rel: string) => fs.readFileSync(`${process.cwd()}/${rel}`, "utf8");

describe("[R10] Metro e2e aliases (session link)", () => {
  it.each([
    ["e2e", "session-link.e2e"],
    ["dev", "session-link"],
    ["personal", "session-link"],
    ["prod", "session-link"],
    [undefined, "session-link"],
  ])("session link for %s -> %s", (v, file) => {
    expect(resolveE2eAlias(SESSION, v)).toEqual(
      expect.stringMatching(new RegExp(`/src/e2e/${file.replace(".", "\\.")}$`)),
    );
  });

  it("leaves every other specifier alone", () => {
    expect(resolveE2eAlias("@/e2e/session", "e2e")).toBeNull();
    expect(resolveE2eAlias("./impl", "e2e")).toBeNull();
    expect(resolveE2eAlias("@/e2e/other", "e2e")).toBeNull();
  });

  it("metro.config.js applies it before anything else", () => {
    const config = read("metro.config.js");
    expect(config).toContain("resolveE2eAlias(moduleName, process.env.APP_VARIANT)");
  });
});
