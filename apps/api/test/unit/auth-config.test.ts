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

  describe("024: a new address's first email is the sign-in email [FR-001, FR-002, FR-004, FR-005]", () => {
    const email = auth.email as Json;
    const templates = email.template as Json;
    const magic = templates.magic_link as Json;
    const confirmation = templates.confirmation as Json | undefined;
    const bodyOf = (t: Json) =>
      readFileSync(new URL(String(t.content_path).replace(/^\.\//, ""), root), "utf8");

    it("sign-ups need confirmation, so a new address gets the Confirm signup template", () => {
      expect(email.enable_confirmations).toBe(true);
    });
    it("the confirmation template exists and matches the magic-link subject and file", () => {
      expect(confirmation).toBeDefined();
      const c = confirmation as Json;
      expect(c.subject).toBe("Your sign-in code");
      expect(magic.subject).toBe("Your sign-in code");
      expect(c.content_path).toBe(magic.content_path);
    });
    it("the shared body has the code, one app link from the builder, and no web link", () => {
      const html = bodyOf(confirmation as Json);
      expect(html).toContain("{{ .Token }}");
      expect(html).not.toContain("{{ .ConfirmationURL }}");
      expect(html).not.toMatch(/https?:\/\//);
      const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
      expect(hrefs).toEqual([
        buildMagicLinkTemplateHref({ linksHost: "links.example.invalid", appScheme: "sportsmgmt" }),
      ]);
    });
  });

  describe("025: an invite is only safe while a signed-in email was proven by a code", () => {
    const why =
      "an invite is tied to the signed-in email, which is only safe while a code proved it";
    const enabledOf = (group: Json) =>
      Object.entries(group).filter(([, v]) => typeof v === "object" && v !== null);
    it("anonymous sign-ins and manual linking are off", () => {
      expect(auth.enable_anonymous_sign_ins, why).toBe(false);
      expect(auth.enable_manual_linking, why).toBe(false);
    });
    it("the phone provider is off", () => {
      expect((auth.sms as Json).enabled, why).toBe(false);
    });
    it("no external, web3 or third-party provider is on", () => {
      for (const key of ["external", "web3", "third_party"]) {
        const group = auth[key] as Json;
        for (const [name, v] of enabledOf(group)) {
          expect((v as Json).enabled, `${key}.${name}: ${why}`).toBe(false);
        }
      }
    });
    it("a new address must confirm with a code", () => {
      expect((auth.email as Json).enable_confirmations, why).toBe(true);
    });
  });
});
