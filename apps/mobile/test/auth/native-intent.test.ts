/** T034: `+native-intent` maps incoming URLs to internal routes (contracts/links.md). */
import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { redirectSystemPath } from "@/app/+native-intent";

// 013: +native-intent imports the payment sheet, which holds the Stripe SDK (no native module in jest).
jest.mock("@/features/fees/paymentSheet", () => require("../mocks/paymentSheet"));
jest.mock("@/auth/supabase", () => ({
  getAuth: () => {
    throw new Error("auth must not be touched");
  },
}));

const TOKEN = "Tok3nForNativeIntentTests_".padEnd(43, "x"); // exactly 43 chars (test/fixtures INVITE_TOKEN has 44)
const HASH = "a".repeat(64);
const HOST = "links.example.invalid";
const go = (path: string, initial = false) => redirectSystemPath({ path, initial });

describe("[FR-016] invite links", () => {
  it("universal link", () => {
    expect(go(`https://${HOST}/i#t=${TOKEN}`)).toBe(`/invite/accept?t=${TOKEN}`);
  });
  it("custom scheme (e2e, fallback button)", () => {
    expect(go(`sportsmgmt://i#t=${TOKEN}`, true)).toBe(`/invite/accept?t=${TOKEN}`);
  });
  it("token in the query string (the S1 fallback form)", () => {
    expect(go(`https://${HOST}/i?t=${TOKEN}`)).toBe(`/invite/accept?t=${TOKEN}`);
  });
  it("a bare path from the router is read as a link on our host", () => {
    expect(go(`/i#t=${TOKEN}`)).toBe(`/invite/accept?t=${TOKEN}`);
  });
  it("a malformed token goes home", () => {
    expect(go(`https://${HOST}/i#t=short`)).toBe("/");
  });
});

describe("[009 FR-003] registration links", () => {
  const CODE = "AbCdEfGhIjKlMnOpQrStUv";
  it("universal link, custom scheme and a bare path open the sign-up page over Kids", () => {
    expect(go(`https://${HOST}/r#c=${CODE}`)).toBe(`/kids/sign-up?c=${CODE}`);
    expect(go(`sportsmgmt://r#c=${CODE}`, true)).toBe(`/kids/sign-up?c=${CODE}`);
    expect(go(`/r#c=${CODE}`)).toBe(`/kids/sign-up?c=${CODE}`);
  });
  it("a malformed code goes home", () => {
    expect(go(`https://${HOST}/r#c=short`)).toBe("/");
  });
});

describe("[FR-001] magic links", () => {
  it("universal link and custom scheme", () => {
    expect(go(`https://${HOST}/auth/confirm#th=${HASH}`)).toBe(`/auth/confirm?th=${HASH}`);
    expect(go(`sportsmgmt://auth/confirm#th=${HASH}`)).toBe(`/auth/confirm?th=${HASH}`);
  });
  it("a bad hash goes home", () => {
    expect(go(`https://${HOST}/auth/confirm#th=zzz`)).toBe("/");
  });
});

describe("everything else goes home and nothing throws", () => {
  it.each([
    `https://${HOST}/anything`,
    `https://evil.example/i#t=${TOKEN}`,
    "http://links.example.invalid/i",
    "otherapp://i",
    "",
    "not a url",
    "/(tabs)/kids",
  ])("%s", (path) => {
    expect(go(path)).toBe("/");
  });
});

describe("without a configured links host", () => {
  const saved = process.env.EXPO_PUBLIC_LINKS_HOST;
  afterEach(() => {
    process.env.EXPO_PUBLIC_LINKS_HOST = saved;
  });
  it("goes home instead of throwing", () => {
    delete process.env.EXPO_PUBLIC_LINKS_HOST;
    expect(go(`sportsmgmt://i#t=${TOKEN}`)).toBe("/");
  });
});

describe("e2e session link in a non-e2e bundle", () => {
  it("routes home without touching auth", () => {
    expect(
      go("sportsmgmt://e2e/session?rt=refreshtoken123&uid=11111111-2222-4333-8444-555555555555"),
    ).toBe("/");
  });
});
