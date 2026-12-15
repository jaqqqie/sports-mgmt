/**
 * [docs/staging.md] The `beta` variant (the TestFlight build): its own name and bundle id, no Apple Pay, no push token request, and the
 * other variants' identifiers unchanged (e2e flows pin `appId`). `APP_VARIANT` is read when the config file loads, so each case isolates modules.
 */
import { afterEach, describe, expect, it, jest } from "@jest/globals";
import type { ConfigContext, ExpoConfig } from "expo/config";

function configFor(variant: string | undefined): ExpoConfig {
  const before = process.env.APP_VARIANT;
  if (variant === undefined) delete process.env.APP_VARIANT;
  else process.env.APP_VARIANT = variant;
  try {
    let config: ExpoConfig | undefined;
    jest.isolateModules(() => {
      const build = (require("../../app.config") as { default: (c: ConfigContext) => ExpoConfig })
        .default;
      config = build({ config: {} } as unknown as ConfigContext);
    });
    if (!config) throw new Error("no config");
    return config;
  } finally {
    if (before === undefined) delete process.env.APP_VARIANT;
    else process.env.APP_VARIANT = before;
  }
}

afterEach(() => {
  jest.resetModules();
});

describe("the beta variant", () => {
  it("is named Sideline360 Beta with its own bundle id and the same scheme", () => {
    const c = configFor("beta");
    expect(c.name).toBe("Sideline360 Beta");
    expect(c.ios?.bundleIdentifier).toBe("com.sideline360.app.beta");
    expect(c.android?.package).toBe("com.sideline360.app.beta");
    expect(c.scheme).toBe("sportsmgmt");
    expect(c.extra?.appVariant).toBe("beta");
  });

  it("declares export compliance so TestFlight does not hold each build", () => {
    expect(configFor("beta").ios?.infoPlist?.ITSAppUsesNonExemptEncryption).toBe(false);
    expect(configFor("prod").ios?.infoPlist).toBeUndefined();
  });

  it("keeps associated domains for the links host", () => {
    expect(configFor("beta").ios?.associatedDomains?.[0]).toMatch(/^applinks:/);
  });

  it.each([
    ["dev", "com.example.sportsmgmt.dev", "Sports Mgmt (dev)"],
    ["e2e", "com.example.sportsmgmt.e2e", "Sports Mgmt (e2e)"],
    ["personal", "com.example.sportsmgmt.personal", "Sports Mgmt (personal)"],
    [undefined, "com.example.sportsmgmt", "Sports Mgmt"],
    ["something-else", "com.example.sportsmgmt", "Sports Mgmt"],
  ])("variant %s keeps its identifiers", (variant, id, name) => {
    const c = configFor(variant);
    expect(c.ios?.bundleIdentifier).toBe(id);
    expect(c.name).toBe(name);
  });
});
