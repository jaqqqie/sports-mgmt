/**
 * [US3-AS9, FR-015, SC-006, research F8, R15] The Time Sensitive Notifications entitlement in `app.config.ts`: `com.apple.developer.usernotifications.time-sensitive`
 * is set for the `dev`, `e2e` and `prod` variants and removed for `personal`, whose free personal team can't sign it (the same rule that strips `aps-environment` and
 * associated domains: `withoutPaidEntitlements`). The iOS entitlements a build ends up with are the static `ios.entitlements` run through the config's entitlements mod,
 * so the test does the same; the existing intent-filter case stays in `app-config.test.ts`.
 * Each variant needs a fresh module (`APP_VARIANT` is read when the file loads).
 */
import { afterEach, describe, expect, it, jest } from "@jest/globals";
import type { ConfigContext, ExpoConfig } from "expo/config";

const KEY = "com.apple.developer.usernotifications.time-sensitive";
const PAID = ["aps-environment", "com.apple.developer.associated-domains"];

type EntitlementsMod = (cfg: Record<string, unknown>) => Promise<{
  modResults: Record<string, unknown>;
}>;

/** What the build's entitlements plist holds for this variant: `ios.entitlements`, then the entitlements mod (if any) over it. */
async function entitlementsFor(
  variant: string,
  plant: Record<string, unknown> = {},
): Promise<Record<string, unknown>> {
  const before = process.env.APP_VARIANT;
  process.env.APP_VARIANT = variant;
  try {
    let config: ExpoConfig | undefined;
    jest.isolateModules(() => {
      const build = (require("../../app.config") as { default: (c: ConfigContext) => ExpoConfig })
        .default;
      config = build({ config: {} } as unknown as ConfigContext);
    });
    if (!config) throw new Error("no config");
    // expo-notifications adds aps-environment at prebuild; start the plist with the paid entitlements a signed build has.
    const plist: Record<string, unknown> = {
      "aps-environment": "development",
      "com.apple.developer.associated-domains": ["applinks:links.example.invalid"],
      ...(config.ios?.entitlements as Record<string, unknown> | undefined),
      ...plant,
    };
    const mod = (config as unknown as { mods?: { ios?: { entitlements?: EntitlementsMod } } }).mods
      ?.ios?.entitlements;
    if (!mod) return plist;
    const out = await mod({
      ...config,
      modResults: plist,
      modRequest: {
        platform: "ios",
        modName: "entitlements",
        projectRoot: ".",
        platformProjectRoot: ".",
      },
    });
    return out.modResults;
  } finally {
    if (before === undefined) delete process.env.APP_VARIANT;
    else process.env.APP_VARIANT = before;
  }
}

afterEach(() => {
  jest.resetModules();
});

describe("[FR-015, research R15] the time-sensitive entitlement", () => {
  it.each(["dev", "e2e", "prod"])("%s: the entitlement is set", async (variant) => {
    expect((await entitlementsFor(variant))[KEY]).toBe(true);
  });

  it("personal: the entitlement is gone, as the other paid entitlements are (planted in the plist, the entitlements mod removes it); dev beside it keeps it", async () => {
    expect((await entitlementsFor("dev"))[KEY]).toBe(true);
    const e = await entitlementsFor("personal", { [KEY]: true });
    expect(e[KEY]).toBeUndefined();
    for (const k of PAID) expect(e[k]).toBeUndefined();
  });

  it("beta: no push or time-sensitive entitlement, but associated domains stay (the API serves the AASA file for the links host)", async () => {
    const e = await entitlementsFor("beta", { [KEY]: true });
    expect(e[KEY]).toBeUndefined();
    expect(e["aps-environment"]).toBeUndefined();
    expect(e["com.apple.developer.associated-domains"]).toBeDefined();
  });

  it("an unset or unknown variant is prod: set", async () => {
    expect((await entitlementsFor("something-else"))[KEY]).toBe(true);
  });

  it("the three signed variants keep the paid entitlements (the harness above would strip them from `personal` only)", async () => {
    for (const v of ["dev", "e2e", "prod"]) {
      const e = await entitlementsFor(v);
      expect(e["aps-environment"]).toBeDefined();
    }
  });
});
