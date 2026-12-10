// areas: auth
/**
 * FR-002 / FR-005: an email code (and its magic-link token) works once. Real GoTrue on the local stack; the code and
 * token hash come from the Auth admin `generateLink` (no e-mail is sent), exactly the values the e-mail carries.
 */

import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { authOptions, readStackEnv } from "./setup.js";

const stack = readStackEnv();
const admin = createClient(stack.apiUrl, stack.secretKey, authOptions);
const anon = () => createClient(stack.apiUrl, stack.publishableKey, authOptions);
const newEmail = () => `otp-${randomBytes(6).toString("hex")}@example.test`;

describe("one-time codes are single use [FR-002, FR-005]", () => {
  it("a 6-digit code signs in the first time and is refused the second time", async () => {
    const email = newEmail();
    const link = await admin.auth.admin.generateLink({ type: "magiclink", email });
    const code = link.data?.properties?.email_otp;
    expect(code).toMatch(/^[0-9]{6}$/);

    const first = await anon().auth.verifyOtp({ email, token: code as string, type: "email" });
    expect(first.error).toBeNull();
    expect(first.data.session).not.toBeNull();

    const second = await anon().auth.verifyOtp({ email, token: code as string, type: "email" });
    expect(second.data.session).toBeNull();
    expect(second.error).not.toBeNull();
  });

  it("a magic-link token hash is refused the second time", async () => {
    const email = newEmail();
    const link = await admin.auth.admin.generateLink({ type: "magiclink", email });
    const tokenHash = link.data?.properties?.hashed_token as string;
    expect(tokenHash).toBeTruthy();

    const first = await anon().auth.verifyOtp({ token_hash: tokenHash, type: "email" });
    expect(first.error).toBeNull();
    const second = await anon().auth.verifyOtp({ token_hash: tokenHash, type: "email" });
    expect(second.data.session).toBeNull();
    expect(second.error).not.toBeNull();
  });
});
