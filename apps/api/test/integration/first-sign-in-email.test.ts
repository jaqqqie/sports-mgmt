// areas: auth
/**
 * 024 US1 / FR-001..FR-003 / SC-002: the first email a brand-new address gets is the sign-in email (one message,
 * a code, an app link, no web link), and the code or the link signs in. Real GoTrue and Mailpit on the local stack.
 * The request is the one the app makes: anon client, signInWithOtp with shouldCreateUser.
 * Emailed requests are kept to five (the local `email_sent` limit is 2/hour but only applies with SMTP on) and
 * `max_frequency` is 1m per address, so the resend case waits 61 s. The returning address is made with the admin createUser (confirmed, no email).
 */
import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { emailsTo, readEmail } from "./_mailpit.js";
import { authOptions, readStackEnv } from "./setup.js";

const stack = readStackEnv();
const admin = createClient(stack.apiUrl, stack.secretKey, authOptions);
const anon = () => createClient(stack.apiUrl, stack.publishableKey, authOptions);
const newEmail = () => `first-${randomBytes(6).toString("hex")}@example.test`;

async function requestCode(email: string) {
  const res = await anon().auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
  expect(res.error).toBeNull();
}

/** Asserts the email shape (FR-001, FR-002, FR-004) and returns the code and the link's token hash. */
async function expectSignInEmail(email: string) {
  await emailsTo(email);
  await new Promise((r) => setTimeout(r, 1500)); // let a second email arrive, if one was sent
  const mails = await emailsTo(email);
  expect(mails).toHaveLength(1); // one email, not a confirm email plus a sign-in email
  const mail = mails[0] as { subject: string; html: string };
  expect(mail.subject).toBe("Your sign-in code");
  const shape = readEmail(mail.html);
  expect(shape.codes).toHaveLength(1);
  expect(shape.hrefs).toHaveLength(1);
  expect(shape.hrefs[0]).toMatch(/^sportsmgmt:\/\/auth\/confirm#th=[A-Za-z0-9_-]+$/);
  expect(shape.webLinks).toEqual([]);
  return {
    code: shape.codes[0] as string,
    tokenHash: (shape.hrefs[0] as string).split("#th=")[1] as string,
  };
}

describe("first sign-in email [US1, FR-001..FR-003]", () => {
  it("US1-AS1, AS2: a new address gets one sign-in email and its code signs in", async () => {
    const email = newEmail();
    await requestCode(email);
    const { code } = await expectSignInEmail(email);
    expect(code).toMatch(/^[0-9]{6}$/);
    const res = await anon().auth.verifyOtp({ email, token: code, type: "email" });
    expect(res.error).toBeNull();
    expect(res.data.session).not.toBeNull();
  });

  it("US1-AS3: a new address's link token signs in", async () => {
    const email = newEmail();
    await requestCode(email);
    const { tokenHash } = await expectSignInEmail(email);
    const res = await anon().auth.verifyOtp({ token_hash: tokenHash, type: "email" });
    expect(res.error).toBeNull();
    expect(res.data.session).not.toBeNull();
  });

  it("US1-AS4: a returning address gets the same email shape and its code signs in", async () => {
    const email = newEmail();
    // An existing, confirmed user (as after a first sign-in), made without an email or the 1m spacing.
    const made = await admin.auth.admin.createUser({ email, email_confirm: true });
    expect(made.error).toBeNull();
    await requestCode(email);
    const { code } = await expectSignInEmail(email);
    const res = await anon().auth.verifyOtp({ email, token: code, type: "email" });
    expect(res.error).toBeNull();
    expect(res.data.session).not.toBeNull();
  });

  it("US1-AS5 / SC-002: a new address that ignores its first code: the newer code signs in, the first is refused", async () => {
    const email = newEmail();
    await requestCode(email);
    const first = await expectSignInEmail(email);
    // A real second emailed request, after the 1m per-address spacing. The admin generateLink is NOT a stand-in
    // here: for an unconfirmed user it writes a different token slot and leaves the first emailed code valid.
    await new Promise((r) => setTimeout(r, 61_000));
    await requestCode(email);
    const mails = await emailsTo(email, 2);
    expect(mails).toHaveLength(2);
    for (const m of mails) expect(m.subject).toBe("Your sign-in code");
    const codes = mails.flatMap((m) => readEmail(m.html).codes);
    const second = codes.find((c) => c !== first.code) as string;
    expect(second).toMatch(/^[0-9]{6}$/);

    const oldTry = await anon().auth.verifyOtp({ email, token: first.code, type: "email" });
    expect(oldTry.data.session).toBeNull();
    expect(oldTry.error).not.toBeNull();
    const newTry = await anon().auth.verifyOtp({ email, token: second, type: "email" });
    expect(newTry.error).toBeNull();
    expect(newTry.data.session).not.toBeNull();
  }, 90_000);
});
