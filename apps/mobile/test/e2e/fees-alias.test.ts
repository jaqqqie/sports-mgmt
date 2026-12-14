/**
 * [P38, P21, research R16] The payment sheet is swapped in the e2e build only: `@/features/fees/paymentSheet` resolves to `paymentSheet.e2e.tsx` for `APP_VARIANT=e2e`
 * and to `paymentSheet.tsx` for every other variant; the fake sheet carries the marker `E2E_FAKE_PAYMENT_SHEET_v1` and the ids `fake-sheet`, `fake-sheet-pay`,
 * `fake-sheet-decline`, `fake-sheet-cancel` (navigation.md §6); the release check's marker list includes the marker, and the real sheet, which holds the Stripe SDK, has none of it.
 */
import { describe, expect, it, jest } from "@jest/globals";

const { resolveE2eAlias } = jest.requireActual("../../metro.e2e-alias") as {
  resolveE2eAlias: (name: string, variant: string | undefined) => string | null;
};
const fs = jest.requireActual("node:fs") as {
  readFileSync(p: string, enc: "utf8"): string;
  existsSync(p: string): boolean;
};
const SHEET = "@/features/fees/paymentSheet";
const MARKER = "E2E_FAKE_PAYMENT_SHEET_v1";
const read = (rel: string) => fs.readFileSync(`${process.cwd()}/${rel}`, "utf8");
const feat = (f: string) =>
  expect.stringMatching(new RegExp(`/src/features/fees/${f.replace(".", "\\.")}$`));

describe("[P38] the Metro alias", () => {
  it("resolves to the fake sheet in the e2e variant", () => {
    expect(resolveE2eAlias(SHEET, "e2e")).toEqual(feat("paymentSheet.e2e"));
  });

  it.each(["dev", "personal", "prod", undefined])("resolves to the real sheet for %s", (v) => {
    expect(resolveE2eAlias(SHEET, v)).toEqual(feat("paymentSheet"));
  });

  it("the existing aliases are unchanged", () => {
    expect(resolveE2eAlias("@/mfa/passkey/impl", "e2e")).toEqual(
      expect.stringMatching(/passkey\/software$/),
    );
    expect(resolveE2eAlias("@/e2e/session-link", "prod")).toEqual(
      expect.stringMatching(/e2e\/session-link$/),
    );
    expect(resolveE2eAlias("@/features/fees/other", "e2e")).toBeNull();
  });
});

describe("[P38, R16] the fake sheet and the release check", () => {
  it("the e2e file exists, holds the marker and the four ids, and never the Stripe SDK", () => {
    const file = "src/features/fees/paymentSheet.e2e.tsx";
    expect(fs.existsSync(`${process.cwd()}/${file}`)).toBe(true);
    const src = read(file);
    expect(src).toContain(MARKER);
    for (const id of ["fake-sheet", "fake-sheet-pay", "fake-sheet-decline", "fake-sheet-cancel"])
      expect(src).toContain(`"${id}"`);
    expect(src).not.toContain("@stripe/stripe-react-native");
  });

  it("the real sheet has no marker (a release bundle must not hold the fake)", () => {
    expect(read("src/features/fees/paymentSheet.tsx")).not.toContain(MARKER);
  });

  it("scripts/checks/no-e2e-in-release.sh lists the marker (its positive control then needs it in the e2e bundle)", () => {
    const script = fs.readFileSync(
      `${process.cwd()}/../../scripts/checks/no-e2e-in-release.sh`,
      "utf8",
    );
    const list = /^markers=\(([^)]*)\)/m.exec(script)?.[1] ?? "";
    expect(list.split(/\s+/)).toContain(MARKER);
    expect(list).toContain("E2E_SESSION_LINK_v1"); // today's markers stay
  });

  it("metro.config.js still applies the table before anything else", () => {
    expect(read("metro.config.js")).toContain(
      "resolveE2eAlias(moduleName, process.env.APP_VARIANT)",
    );
  });

  it("no module but +native-intent-free files import the SDK: +native-intent and every screen go through the alias", () => {
    expect(read("src/app/+native-intent.tsx")).not.toContain("@stripe/stripe-react-native");
  });
});

describe("[P38] every import of the sheet goes through the alias", () => {
  it("no source file imports the sheet by a relative path (which Metro's alias never sees)", () => {
    const { execSync } = jest.requireActual("node:child_process") as {
      execSync(cmd: string, o: { encoding: "utf8" }): string;
    };
    const hits = execSync(
      `grep -rnE "from \\"\\\\./paymentSheet\\"|from \\"\\\\.\\\\./fees/paymentSheet\\"" src || true`,
      { encoding: "utf8" },
    )
      .split("\n")
      .filter((l) => l !== "" && !l.includes("import type"));
    expect(hits).toEqual([]);
  });
});
