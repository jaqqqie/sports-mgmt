/**
 * FR-002 / FR-005: the real supabase/config.jsonc keeps the sign-in code and session settings the spec fixes.
 * Also pins the magic-link email template href to the contracts builder so the two cannot drift (plan D1).
 */
import { readFileSync } from "node:fs";
import { buildMagicLinkTemplateHref } from "@sm/contracts";
import { describe, expect, it } from "vitest";

const root = new URL("../../../../", import.meta.url);

/** Strips // and /* *\/ comments and trailing commas, leaving string contents (URLs, globs) alone. */
function parseJsonc(text: string): unknown {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const c = text[i] as string;
    const n = text[i + 1];
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
    } else if (c === "/" && n === "/") {
      while (i < text.length && text[i] !== "\n") i++;
    } else if (c === "/" && n === "*") {
      const end = text.indexOf("*/", i + 2);
      i = end < 0 ? text.length : end + 2;
    } else {
      out += c;
      i++;
    }
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, "$1"));
}

type Json = { [k: string]: Json | string | number | boolean | null };
const config = parseJsonc(readFileSync(new URL("supabase/config.jsonc", root), "utf8")) as Json;
const auth = config.auth as Json;

describe("supabase/config.jsonc [FR-002, FR-005]", () => {
  it("email codes are 6 digits and expire in 10 minutes", () => {
    const email = auth.email as Json;
    expect(email.otp_length).toBe(6);
    expect(email.otp_expiry).toBe(600);
  });
  it("sessions end after 30 days of inactivity (720h)", () => {
    expect((auth.sessions as Json).inactivity_timeout).toBe("720h");
  });
  it("at most one email per minute per address", () => {
    expect((auth.email as Json).max_frequency).toBe("1m");
  });
  it("the magic-link template href is the contracts builder's output", () => {
    const tpl = ((auth.email as Json).template as Json).magic_link as Json;
    const html = readFileSync(new URL(String(tpl.content_path).replace(/^\.\//, ""), root), "utf8");
    const href = /href="([^"]+)"/.exec(html)?.[1];
    expect(href).toBe(
      buildMagicLinkTemplateHref({ linksHost: "links.example.invalid", appScheme: "sportsmgmt" }),
    );
  });
});
