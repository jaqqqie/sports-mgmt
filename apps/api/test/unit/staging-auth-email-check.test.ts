/**
 * 024 US2 / FR-006: the staging check compares the hosted Auth email settings with the repo's. Pure comparison, no
 * network. The module is loaded by a computed specifier so typecheck needs no .d.ts for the .mjs file.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

interface Line {
  setting: string;
  ok: boolean;
  expected?: string;
  note?: string;
}
interface Result {
  status: "match" | "different" | "unreadable";
  lines: Line[];
  missing: string[];
}
interface Mod {
  readRepoSettings(root: string): {
    confirmEmail: boolean;
    otpLength: number;
    otpExpiry: number;
    magicLink: { subject: string; body: string };
    confirmation: { subject: string; body: string };
  };
  compareAuthEmail(
    repo: ReturnType<Mod["readRepoSettings"]>,
    hosted: Record<string, unknown>,
  ): Result;
}

const specifier = "../../../../scripts/staging/check-auth-email.mjs";
const modUrl = new URL(specifier, import.meta.url);
const mod = (await import(/* @vite-ignore */ modUrl.href)) as Mod;
const rootDir = new URL("../../../../", import.meta.url).pathname;
const repo = mod.readRepoSettings(rootDir);

const STOCK_BODY =
  '<h2>Confirm your signup</h2><a href="{{ .ConfirmationURL }}">Confirm your mail</a>';
/** A hosted answer equal to the repo (the Management API field names, spec FR-006). */
const hostedOk = (): Record<string, unknown> => ({
  mailer_autoconfirm: false,
  mailer_otp_length: repo.otpLength,
  mailer_otp_exp: repo.otpExpiry,
  mailer_subjects_confirmation: repo.confirmation.subject,
  mailer_subjects_magic_link: repo.magicLink.subject,
  mailer_templates_confirmation_content: repo.confirmation.body,
  mailer_templates_magic_link_content: repo.magicLink.body,
  // 025: only email sign-in is on
  external_email_enabled: true,
  external_anonymous_users_enabled: false,
  external_phone_enabled: false,
  external_google_enabled: false,
  external_apple_enabled: false,
  saml_enabled: false,
  security_manual_linking_enabled: false,
});
const line = (r: Result, setting: string) => r.lines.find((l) => l.setting === setting);

describe("check-auth-email comparison [US2, FR-006]", () => {
  it("reads the real repo config: confirmations on, 6 digits, 600 s, equal templates", () => {
    expect(repo.confirmEmail).toBe(true);
    expect(repo.otpLength).toBe(6);
    expect(repo.otpExpiry).toBe(600);
    expect(repo.confirmation.subject).toBe(repo.magicLink.subject);
    expect(repo.confirmation.body.trim()).toBe(repo.magicLink.body.trim());
  });

  it("US2-AS1: everything equal is a match", () => {
    const r = mod.compareAuthEmail(repo, hostedOk());
    expect(r.status).toBe("match");
    expect(r.missing).toEqual([]);
    expect(r.lines.every((l) => l.ok)).toBe(true);
    for (const s of [
      "confirm_email",
      "otp_length",
      "otp_expiry",
      "magic_link.subject",
      "magic_link.body",
      "confirmation.subject",
      "confirmation.body",
    ]) {
      expect(line(r, s), s).toBeDefined();
    }
  });

  it("US2-AS2: the stock Confirm signup email is different, and the note names the confirmation URL", () => {
    const r = mod.compareAuthEmail(repo, {
      ...hostedOk(),
      mailer_subjects_confirmation: "Confirm your email address",
      mailer_templates_confirmation_content: STOCK_BODY,
    });
    expect(r.status).toBe("different");
    expect(line(r, "confirmation.subject")?.ok).toBe(false);
    const body = line(r, "confirmation.body");
    expect(body?.ok).toBe(false);
    expect(body?.note).toMatch(/ConfirmationURL/);
    expect(body?.note).not.toContain(STOCK_BODY);
    expect(line(r, "magic_link.body")?.ok).toBe(true);
  });

  it("a different body says whether the code placeholder is there, and never echoes the body", () => {
    const hosted = "<p>Hello {{ .Token }} and nothing else, secret-marker-123</p>";
    const r = mod.compareAuthEmail(repo, {
      ...hostedOk(),
      mailer_templates_confirmation_content: hosted,
    });
    const note = line(r, "confirmation.body")?.note ?? "";
    expect(note).toMatch(/has a code placeholder/);
    const none = mod.compareAuthEmail(repo, {
      ...hostedOk(),
      mailer_templates_confirmation_content: STOCK_BODY,
    });
    expect(line(none, "confirmation.body")?.note).toMatch(/no code placeholder/);
    expect(note).not.toContain("secret-marker-123");
  });

  it("edge: Confirm email off (autoconfirm true) is different", () => {
    const r = mod.compareAuthEmail(repo, { ...hostedOk(), mailer_autoconfirm: true });
    expect(r.status).toBe("different");
    expect(line(r, "confirm_email")?.ok).toBe(false);
  });

  it("a wrong expiry or code length is different", () => {
    const exp = mod.compareAuthEmail(repo, { ...hostedOk(), mailer_otp_exp: 3600 });
    expect(exp.status).toBe("different");
    expect(line(exp, "otp_expiry")?.ok).toBe(false);
    const len = mod.compareAuthEmail(repo, { ...hostedOk(), mailer_otp_length: 8 });
    expect(len.status).toBe("different");
    expect(line(len, "otp_length")?.ok).toBe(false);
  });

  it("a missing field is unreadable and listed, never a match", () => {
    const hosted = hostedOk();
    delete hosted.mailer_templates_confirmation_content;
    const r = mod.compareAuthEmail(repo, hosted);
    expect(r.status).toBe("unreadable");
    expect(r.missing).toEqual(["mailer_templates_confirmation_content"]);
    const empty = mod.compareAuthEmail(repo, {});
    expect(empty.status).toBe("unreadable");
    expect(empty.missing).toHaveLength(12);
  });

  it("025: only email sign-in on is a match, and the check lists each setting", () => {
    const r = mod.compareAuthEmail(repo, hostedOk());
    expect(r.status).toBe("match");
    for (const s of ["external_email_enabled", "external_google_enabled", "saml_enabled"]) {
      expect(line(r, s)?.ok, s).toBe(true);
    }
  });

  it("025: any other provider on is different and named", () => {
    const r = mod.compareAuthEmail(repo, { ...hostedOk(), external_github_enabled: true });
    expect(r.status).toBe("different");
    expect(line(r, "external_github_enabled")?.ok).toBe(false);
    expect(line(r, "external_github_enabled")?.expected).toMatch(/github/);
    expect(r.lines.filter((l) => !l.ok)).toHaveLength(1);
  });

  it("025: phone, anonymous, SAML, manual linking or email turned the wrong way is different", () => {
    for (const [name, value] of [
      ["external_phone_enabled", true],
      ["external_anonymous_users_enabled", true],
      ["saml_enabled", true],
      ["security_manual_linking_enabled", true],
      ["external_email_enabled", false],
    ] as const) {
      const r = mod.compareAuthEmail(repo, { ...hostedOk(), [name]: value });
      expect(r.status, name).toBe("different");
      expect(line(r, name)?.ok, name).toBe(false);
    }
  });

  it("025: a missing or wrong-typed provider setting is unreadable, never a match", () => {
    for (const name of [
      "saml_enabled",
      "external_email_enabled",
      "security_manual_linking_enabled",
    ]) {
      const hosted = hostedOk();
      delete hosted[name];
      const r = mod.compareAuthEmail(repo, hosted);
      expect(r.status, name).toBe("unreadable");
      expect(r.missing).toEqual([name]);
    }
    const r = mod.compareAuthEmail(repo, { ...hostedOk(), external_google_enabled: "false" });
    expect(r.status).toBe("unreadable");
    expect(r.missing).toEqual(["external_google_enabled"]);
  });

  it("a hosted body with CRLF line endings and outer whitespace counts as equal", () => {
    const crlf = `\n  ${repo.confirmation.body.replace(/\r?\n/g, "\r\n")}\r\n\r\n`;
    const r = mod.compareAuthEmail(repo, {
      ...hostedOk(),
      mailer_templates_confirmation_content: crlf,
      mailer_templates_magic_link_content: crlf,
    });
    expect(r.status).toBe("match");
  });

  it("a never-edited template (null) is different and named, not unreadable", () => {
    const r = mod.compareAuthEmail(repo, {
      ...hostedOk(),
      mailer_subjects_confirmation: null,
      mailer_templates_confirmation_content: null,
    });
    expect(r.status).toBe("different");
    expect(r.missing).toEqual([]);
    expect(line(r, "confirmation.subject")?.ok).toBe(false);
    expect(line(r, "confirmation.body")?.ok).toBe(false);
    expect(line(r, "confirmation.body")?.note).toMatch(/Supabase's own email/);
    expect(line(r, "magic_link.body")?.ok).toBe(true);
  });

  it("US2-AS4: with no token it says how to get one and does not pass, also through a symlinked path", () => {
    const script = new URL(specifier, import.meta.url).pathname;
    const dir = mkdtempSync(join(tmpdir(), "check-auth-email-"));
    try {
      const linked = join(dir, "repo");
      symlinkSync(rootDir, linked);
      for (const path of [script, join(linked, "scripts/staging/check-auth-email.mjs")]) {
        const env = { ...process.env };
        delete env.SUPABASE_ACCESS_TOKEN;
        const run = spawnSync(process.execPath, [path, "--ref", "abcdefghijklmnopqrst"], {
          env,
          encoding: "utf8",
        });
        expect(run.status).toBe(2);
        expect(run.stderr).toMatch(/could not check: SUPABASE_ACCESS_TOKEN is not set/);
        expect(run.stdout).not.toMatch(/match/);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("US2-AS3 / FR-006: the script only reads (GET), no write verb in its source", () => {
    const src = readFileSync(new URL(specifier, import.meta.url), "utf8");
    for (const m of src.matchAll(/method\s*:\s*["'`]?([A-Za-z]+)/g)) expect(m[1]).toBe("GET");
    for (const verb of ["PATCH", "PUT", "POST", "DELETE"]) expect(src).not.toContain(verb);
  });
});
