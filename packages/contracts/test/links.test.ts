import { describe, expect, it } from "vitest";
import {
  buildAdminInviteUrl,
  buildInviteUrl,
  buildMagicLinkTemplateHref,
  parseIncomingUrl,
  toInternalPath,
} from "../src/links.js";

const cfg = { linksHost: "links.example.invalid", appScheme: "sportsmgmt" };
const T = "A".repeat(43);
const INVITE = "abcDEF012-_".repeat(4).slice(0, 43);
const HASH = "a1b2c3d4e5".repeat(5); // 50 hex

describe("parseIncomingUrl [FR-015] [FR-016]", () => {
  it("invite, universal link", () => {
    expect(parseIncomingUrl(`https://links.example.invalid/i#t=${INVITE}`, cfg)).toEqual({
      kind: "invite",
      token: INVITE,
      path: `/invite/accept?t=${INVITE}`,
    });
  });
  it("invite, custom scheme", () => {
    expect(parseIncomingUrl(`sportsmgmt://i#t=${INVITE}`, cfg)).toMatchObject({
      kind: "invite",
      token: INVITE,
    });
  });
  it("invite, token in query (fallback)", () => {
    expect(parseIncomingUrl(`https://links.example.invalid/i?t=${T}`, cfg)).toMatchObject({
      kind: "invite",
    });
    expect(parseIncomingUrl(`sportsmgmt://i?t=${T}`, cfg)).toMatchObject({ kind: "invite" });
  });
  it("magic link, both forms", () => {
    const expected = { kind: "magic_link", tokenHash: HASH, path: `/auth/confirm?th=${HASH}` };
    expect(parseIncomingUrl(`https://links.example.invalid/auth/confirm#th=${HASH}`, cfg)).toEqual(
      expected,
    );
    expect(parseIncomingUrl(`sportsmgmt://auth/confirm#th=${HASH}`, cfg)).toEqual(expected);
  });
  it("magic link, query fallback", () => {
    expect(parseIncomingUrl(`sportsmgmt://auth/confirm?th=${HASH}`, cfg).kind).toBe("magic_link");
  });
  it("host match is case-insensitive; trailing slash tolerated", () => {
    expect(parseIncomingUrl(`https://LINKS.Example.invalid/i/#t=${T}`, cfg).kind).toBe("invite");
  });
  it("extra params are ignored; fragment wins over query", () => {
    const r = parseIncomingUrl(
      `https://links.example.invalid/i?t=${"B".repeat(43)}#utm=x&t=${T}&z=1`,
      cfg,
    );
    expect(r).toMatchObject({ kind: "invite", token: T });
  });
  it("other path on the host goes home", () => {
    const r = parseIncomingUrl("https://links.example.invalid/whatever", cfg);
    expect(r).toEqual({ kind: "home", path: "/" });
    expect(parseIncomingUrl("https://links.example.invalid", cfg)).toEqual({
      kind: "home",
      path: "/",
    });
  });
  it("wrong host, http, wrong scheme are unknown", () => {
    for (const u of [
      `https://evil.example/i#t=${T}`,
      `https://links.example.invalid.evil.example/i#t=${T}`,
      `https://links.example.invalid:8443/i#t=${T}`,
      `https://user@links.example.invalid/i#t=${T}`,
      `http://links.example.invalid/i#t=${T}`,
      `other://i#t=${T}`,
    ]) {
      expect(parseIncomingUrl(u, cfg)).toEqual({ kind: "unknown" });
    }
  });
  it("missing fragment or token is unknown", () => {
    for (const u of [
      "https://links.example.invalid/i",
      "https://links.example.invalid/i#",
      "https://links.example.invalid/i#x=1",
      "https://links.example.invalid/auth/confirm",
      "sportsmgmt://i#t=",
    ]) {
      expect(parseIncomingUrl(u, cfg)).toEqual({ kind: "unknown" });
    }
  });
  it("bad token shapes are unknown", () => {
    for (const u of [
      `https://links.example.invalid/i#t=${"A".repeat(42)}`,
      `https://links.example.invalid/i#t=${"A".repeat(44)}`,
      `https://links.example.invalid/i#t=${"A".repeat(42)}!`,
      `https://links.example.invalid/auth/confirm#th=${"a".repeat(39)}`,
      `https://links.example.invalid/auth/confirm#th=${"a".repeat(65)}`,
      `https://links.example.invalid/auth/confirm#th=${"g".repeat(40)}`,
    ]) {
      expect(parseIncomingUrl(u, cfg)).toEqual({ kind: "unknown" });
    }
  });
  it("never throws on garbage; unknown maps to /", () => {
    for (const u of ["", " ", "%%%", "://", "https://", "#", null as unknown as string]) {
      const r = parseIncomingUrl(u, cfg);
      expect(r.kind === "unknown" || r.kind === "home").toBe(true);
      expect(toInternalPath(r)).toMatch(/^\//);
    }
    expect(toInternalPath({ kind: "unknown" })).toBe("/");
  });
  it("builders round-trip through the parser", () => {
    expect(parseIncomingUrl(buildInviteUrl(INVITE, cfg), cfg)).toMatchObject({ token: INVITE });
    expect(buildMagicLinkTemplateHref(cfg)).toBe("sportsmgmt://auth/confirm#th={{ .TokenHash }}");
  });
  it("emits the https form when asked, and the parser accepts both", () => {
    const https = { ...cfg, form: "https" as const };
    expect(buildInviteUrl(INVITE, https)).toBe(`https://links.example.invalid/i#t=${INVITE}`);
    expect(buildMagicLinkTemplateHref(https)).toBe(
      "https://links.example.invalid/auth/confirm#th={{ .TokenHash }}",
    );
    expect(parseIncomingUrl(buildInviteUrl(INVITE, https), cfg)).toMatchObject({ token: INVITE });
    expect(buildInviteUrl(INVITE, cfg)).toBe(`sportsmgmt://i#t=${INVITE}`);
  });
  it("token is carried in the fragment, not the query [FR-029]", () => {
    expect(buildInviteUrl(INVITE, cfg)).not.toContain("?");
    expect(buildInviteUrl(INVITE, cfg)).toContain("#t=");
  });
});

describe("admin invite links (002)", () => {
  const https = { ...cfg, form: "https" as const };
  const expected = {
    kind: "admin_invite",
    token: INVITE,
    path: `/admin-invite/accept?t=${INVITE}`,
  };
  it("both forms route to the admin accept screen", () => {
    expect(parseIncomingUrl(`https://links.example.invalid/a#t=${INVITE}`, cfg)).toEqual(expected);
    expect(parseIncomingUrl(`sportsmgmt://a#t=${INVITE}`, cfg)).toEqual(expected);
    expect(parseIncomingUrl(`sportsmgmt://a?t=${INVITE}`, cfg)).toEqual(expected);
  });
  it("missing or malformed token is unknown", () => {
    for (const u of [
      "https://links.example.invalid/a",
      "https://links.example.invalid/a#",
      "sportsmgmt://a#t=",
      `https://links.example.invalid/a#t=${"A".repeat(42)}`,
      `sportsmgmt://a#t=${"A".repeat(44)}`,
    ]) {
      expect(parseIncomingUrl(u, cfg)).toEqual({ kind: "unknown" });
    }
  });
  it("an /i token never routes to the admin screen, and /a never to the guardian one", () => {
    expect(parseIncomingUrl(`sportsmgmt://i#t=${INVITE}`, cfg).kind).toBe("invite");
    expect(parseIncomingUrl(`sportsmgmt://a#t=${INVITE}`, cfg).kind).toBe("admin_invite");
  });
  it("builder emits the configured form, token in the fragment, and round-trips", () => {
    expect(buildAdminInviteUrl(INVITE, cfg)).toBe(`sportsmgmt://a#t=${INVITE}`);
    expect(buildAdminInviteUrl(INVITE, https)).toBe(`https://links.example.invalid/a#t=${INVITE}`);
    expect(buildAdminInviteUrl(INVITE, cfg)).not.toContain("?");
    expect(parseIncomingUrl(buildAdminInviteUrl(INVITE, https), cfg)).toEqual(expected);
    expect(parseIncomingUrl(buildAdminInviteUrl(INVITE, cfg), https)).toEqual(expected);
    expect(toInternalPath(expected as never)).toBe(expected.path);
  });
});
