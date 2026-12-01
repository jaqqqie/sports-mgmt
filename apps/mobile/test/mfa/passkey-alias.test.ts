/** [R10] The software authenticator is never in a non-e2e bundle: `@/mfa/passkey/impl` maps by APP_VARIANT. */
import { describe, expect, it, jest } from "@jest/globals";

const { ALIAS, passkeyImplPath } = jest.requireActual("../../metro.passkey-alias") as {
  ALIAS: string;
  passkeyImplPath: (name: string, variant: string | undefined) => string | null;
};
const fs = jest.requireActual("node:fs") as { readFileSync(p: string, enc: "utf8"): string };
const read = (rel: string) => fs.readFileSync(`${process.cwd()}/${rel}`, "utf8");
const src = (f: string) => expect.stringMatching(new RegExp(`/src/mfa/passkey/${f}$`));

describe("[R10] Metro alias for the passkey client", () => {
  it("resolves to the software authenticator in the e2e variant", () => {
    expect(passkeyImplPath(ALIAS, "e2e")).toEqual(src("software"));
  });

  it.each(["dev", "personal", "prod", undefined])(
    "resolves to the OS passkey sheet for %s",
    (v) => {
      expect(passkeyImplPath(ALIAS, v)).toEqual(src("native"));
    },
  );

  it("leaves every other specifier alone", () => {
    expect(passkeyImplPath("@/mfa/client", "e2e")).toBeNull();
    expect(passkeyImplPath("./impl", "e2e")).toBeNull();
  });

  it("metro.config.js applies it before anything else", () => {
    const config = read("metro.config.js");
    expect(config).toContain("passkeyImplPath(moduleName, process.env.APP_VARIANT)");
  });

  it("no module but software.ts imports the software authenticator", () => {
    for (const f of ["native.ts", "impl.ts", "types.ts"]) {
      expect(read(`src/mfa/passkey/${f}`)).not.toMatch(/test-authenticator|\.\/software/);
    }
  });
});
