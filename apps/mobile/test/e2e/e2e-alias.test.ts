/** [R10] Test-only code is never in a non-e2e bundle: `@/mfa/passkey/impl` and `@/e2e/session-link` map by APP_VARIANT. */
import { describe, expect, it, jest } from "@jest/globals";

const { resolveE2eAlias } = jest.requireActual("../../metro.e2e-alias") as {
  resolveE2eAlias: (name: string, variant: string | undefined) => string | null;
};
const ALIAS = "@/mfa/passkey/impl";
const SESSION = "@/e2e/session-link";
const fs = jest.requireActual("node:fs") as { readFileSync(p: string, enc: "utf8"): string };
const read = (rel: string) => fs.readFileSync(`${process.cwd()}/${rel}`, "utf8");
const src = (f: string) => expect.stringMatching(new RegExp(`/src/mfa/passkey/${f}$`));

describe("[R10] Metro e2e aliases (passkey client, session link)", () => {
  it("resolves to the software authenticator in the e2e variant", () => {
    expect(resolveE2eAlias(ALIAS, "e2e")).toEqual(src("software"));
  });

  it.each(["dev", "personal", "prod", undefined])(
    "resolves to the OS passkey sheet for %s",
    (v) => {
      expect(resolveE2eAlias(ALIAS, v)).toEqual(src("native"));
    },
  );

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
    expect(resolveE2eAlias("@/mfa/client", "e2e")).toBeNull();
    expect(resolveE2eAlias("./impl", "e2e")).toBeNull();
    expect(resolveE2eAlias("@/e2e/other", "e2e")).toBeNull();
  });

  it("metro.config.js applies it before anything else", () => {
    const config = read("metro.config.js");
    expect(config).toContain("resolveE2eAlias(moduleName, process.env.APP_VARIANT)");
  });

  it("no module but software.ts imports the software authenticator", () => {
    for (const f of ["native.ts", "impl.ts", "types.ts"]) {
      expect(read(`src/mfa/passkey/${f}`)).not.toMatch(/test-authenticator|\.\/software/);
    }
  });
});
