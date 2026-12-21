// Read-only check (024): does a hosted Supabase project send the sign-in emails this repo declares?
//
//   SUPABASE_ACCESS_TOKEN=... node scripts/staging/check-auth-email.mjs [--ref <project ref>]
//
// It reads the project's auth settings once and compares them with supabase/config.jsonc and the email template:
// "Confirm email" on, both email subjects and bodies (a never-seen address gets the Confirm signup email, everyone
// else the Magic Link one), the code length and the code life, and (025) that no other way to sign in is on: no
// external provider but email, no phone, anonymous, SAML or manual linking. It changes nothing on the project and prints neither
// the token nor the answer. Exit 0: all read and equal. Exit 1: something differs. Exit 2: it could not check.
import { readFileSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** Strips comments and trailing commas from JSONC, leaving string contents alone. */
function parseJsonc(text) {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const c = text[i];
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

/** What the repo declares for sign-in emails. Throws if the config lacks a template. */
export function readRepoSettings(rootDir) {
  const config = parseJsonc(readFileSync(join(rootDir, "supabase/config.jsonc"), "utf8"));
  const email = config?.auth?.email ?? {};
  const template = (name) => {
    const t = email.template?.[name];
    if (!t?.subject || !t?.content_path) {
      throw new Error(`supabase/config.jsonc has no auth.email.template.${name}`);
    }
    return { subject: t.subject, body: readFileSync(resolve(rootDir, t.content_path), "utf8") };
  };
  return {
    confirmEmail: email.enable_confirmations === true,
    otpLength: email.otp_length,
    otpExpiry: email.otp_expiry,
    magicLink: template("magic_link"),
    confirmation: template("confirmation"),
  };
}

const normalise = (s) => s.replace(/\r\n/g, "\n").trim();

const STOCK_NOTE = "the hosted project still uses Supabase's own email here (never edited)";

function bodyNote(hostedBody) {
  const code = hostedBody.includes("{{ .Token }}") ? "has a" : "has no";
  const url = hostedBody.includes("{{ .ConfirmationURL }}") ? "has a" : "has no";
  return `the hosted email ${code} code placeholder and ${url} browser confirmation link ({{ .ConfirmationURL }})`;
}

/**
 * Compares the repo's settings with a hosted project's auth settings (the management service's answer).
 * A field the answer lacks makes the result "unreadable": never a match.
 */
export function compareAuthEmail(repo, hosted) {
  const lines = [];
  const missing = [];
  // A template or subject nobody edited may come back as null: that is Supabase's own email, a difference.
  // A field that is absent or of another type means the answer could not be read.
  const field = (name, type, nullable = false) => {
    const v = hosted?.[name];
    if (nullable && v === null) return null;
    if (typeof v !== type) {
      missing.push(name);
      return undefined;
    }
    return v;
  };
  const add = (setting, hostedValue, ok, expected, note) => {
    if (hostedValue === undefined) return;
    lines.push(ok ? { setting, ok } : { setting, ok, expected, ...(note ? { note } : {}) });
  };

  const autoconfirm = field("mailer_autoconfirm", "boolean");
  add(
    "confirm_email",
    autoconfirm,
    autoconfirm === !repo.confirmEmail,
    repo.confirmEmail ? '"Confirm email" on' : '"Confirm email" off',
  );
  const length = field("mailer_otp_length", "number");
  add("otp_length", length, length === repo.otpLength, `${repo.otpLength} digits`);
  const expiry = field("mailer_otp_exp", "number");
  add("otp_expiry", expiry, expiry === repo.otpExpiry, `${repo.otpExpiry} seconds`);

  for (const [key, name, mine] of [
    ["magic_link", "Magic Link", repo.magicLink],
    ["confirmation", "Confirm signup", repo.confirmation],
  ]) {
    const subject = field(`mailer_subjects_${key}`, "string", true);
    add(
      `${key}.subject`,
      subject,
      subject === mine.subject,
      `"${mine.subject}" (${name} email)`,
      subject === null ? STOCK_NOTE : undefined,
    );
    const body = field(`mailer_templates_${key}_content`, "string", true);
    const same = typeof body === "string" && normalise(body) === normalise(mine.body);
    add(
      `${key}.body`,
      body,
      same,
      `the whole of supabase/templates/magic_link.html pasted into the ${name} template`,
      same || body === undefined ? undefined : body === null ? STOCK_NOTE : bodyNote(body),
    );
  }

  // 025: an invite is tied to the address a code proved, so no other way to sign in may be on. Fixed names first
  // (a missing one makes the answer unreadable), then every other external_*_enabled key in the answer must be off.
  const fixed = [
    ["external_email_enabled", true, "email sign-in on"],
    ["external_anonymous_users_enabled", false, "anonymous sign-ins off"],
    ["external_phone_enabled", false, "phone sign-in off"],
    ["saml_enabled", false, "SAML sign-in off"],
    ["security_manual_linking_enabled", false, "manual identity linking off"],
  ];
  for (const [name, want, text] of fixed) {
    const v = field(name, "boolean");
    add(name, v, v === want, text);
  }
  const fixedNames = new Set(fixed.map(([name]) => name));
  for (const name of Object.keys(hosted ?? {}).sort()) {
    if (!/^external_.+_enabled$/.test(name) || fixedNames.has(name)) continue;
    const v = field(name, "boolean");
    add(name, v, v === false, `the ${name.slice(9, -8)} sign-in provider off`);
  }

  const status =
    missing.length > 0 ? "unreadable" : lines.every((l) => l.ok) ? "match" : "different";
  return { status, lines, missing };
}

const cannot = (message) => {
  console.error(`check-auth-email: could not check: ${message}`);
  process.exit(2);
};

async function main() {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const args = process.argv.slice(2);
  let ref = args[0] === "--ref" ? args[1] : undefined;
  if (args.length > 0 && !ref) cannot("usage: check-auth-email.mjs [--ref <project ref>]");
  if (!ref) {
    try {
      ref = readFileSync(join(root, "supabase/.temp/project-ref"), "utf8").trim();
    } catch {
      cannot("no project. Pass --ref <project ref>, or run `pnpm exec supabase link` first.");
    }
  }
  if (!/^[a-z0-9]{16,32}$/.test(ref)) cannot("the project ref does not look like one.");
  const { SUPABASE_ACCESS_TOKEN: token } = process.env;
  if (!token) {
    cannot(
      "SUPABASE_ACCESS_TOKEN is not set. Make a personal access token at " +
        "supabase.com/dashboard/account/tokens and export it in this shell (not in a file in the repo).",
    );
  }

  let repo;
  try {
    repo = readRepoSettings(root);
  } catch (e) {
    cannot(
      `this repo's own settings could not be read (${e instanceof Error ? e.message : "error"}).`,
    );
  }
  let hosted;
  try {
    const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/config/auth`, {
      headers: { authorization: `Bearer ${token}`, accept: "application/json" },
      signal: AbortSignal.timeout(30_000),
    });
    if (res.status === 401 || res.status === 403) {
      cannot(
        `the settings request for project ${ref} answered ${res.status}: the token is wrong, expired or not ` +
          "allowed to read this project. Make a new one at supabase.com/dashboard/account/tokens.",
      );
    }
    if (!res.ok) cannot(`the settings request for project ${ref} answered ${res.status}.`);
    hosted = await res.json();
  } catch {
    cannot(
      `the settings request for project ${ref} failed (network, or an answer that is not JSON).`,
    );
  }

  const result = compareAuthEmail(repo, hosted);
  console.log(`Sign-in email settings of project ${ref}, compared with this repo:`);
  for (const l of result.lines) {
    console.log(
      l.ok ? `  ok         ${l.setting}` : `  DIFFERENT  ${l.setting}: should be ${l.expected}`,
    );
    if (l.note) console.log(`             ${l.note}`);
  }
  if (result.status === "unreadable") {
    cannot(`the answer has no ${result.missing.join(", ")}. Nothing was changed.`);
  }
  if (result.status === "different") {
    console.log(
      "Result: DIFFERENT. Fix the settings in the Supabase dashboard (docs/staging.md step 3) and run this again.",
    );
    process.exit(1);
  }
  console.log("Result: all sign-in email settings match. Nothing was changed.");
}

// Runs only when started as a script (not when a test imports it). Node gives import.meta.url as the real path,
// so argv[1] is resolved too: started through a symlinked folder it would otherwise do nothing and exit 0.
const startedAs = process.argv[1] ? pathToFileURL(realpathSync(process.argv[1])).href : "";
if (startedAs === import.meta.url) await main();
