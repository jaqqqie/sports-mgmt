/** [FR-007] [FR-009] `mfa/client.ts`: talks only to our API, pauses refresh around verify, hands over the session. */

import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { View } from "react-native";
import {
  beginTotp,
  checkWithCode,
  checkWithPasskey,
  confirmTotp,
  enrolPasskey,
  mfaApi,
  verify,
} from "@/mfa/client";
import { newApi } from "../_support";
import type { FakeAuthImpl } from "../fake-api/auth";
import { emptyMfaWorld, mfaStatus } from "../fake-api/mfa";
import { fakePasskey } from "../fake-api/mocks/passkey-impl";
import { renderApp } from "../render";

jest.mock("@/mfa/passkey/impl", () => require("../fake-api/mocks/passkey-impl"));

beforeEach(() => fakePasskey.reset());

const setup = async (status = mfaStatus()) => {
  const api = newApi({ mfa: { ...emptyMfaWorld(), status } });
  const r = await renderApp(<View />, { api });
  return { api, auth: r.auth as FakeAuthImpl };
};

describe("[FR-009] passkey setup", () => {
  it("enrols, creates the passkey from the server's options, and verifies", async () => {
    const { api } = await setup();
    await enrolPasskey();
    expect(api.callsTo("POST", "/v1/mfa/enroll")[0]?.body).toEqual({ kind: "passkey" });
    expect(fakePasskey.creates).toHaveLength(1);
    expect(fakePasskey.creates[0]).toMatchObject({ challenge: "Y2hhbGxlbmdl" });
    expect(api.callsTo("POST", "/v1/mfa/verify")[0]?.body).toMatchObject({
      factorId: "factor-1",
      challengeId: "challenge-1",
      passkey: { type: "create", credential: { id: "Y3JlZA" } },
    });
  });

  it("a cancelled passkey prompt verifies nothing", async () => {
    const { api, auth } = await setup();
    fakePasskey.queue.push("cancelled");
    await expect(enrolPasskey()).rejects.toMatchObject({ code: "cancelled" });
    expect(api.callsTo("POST", "/v1/mfa/verify")).toEqual([]);
    expect(auth.sessionsSet).toEqual([]);
  });
});

describe("[FR-009] authenticator setup", () => {
  it("begins with the secret and uri, then confirms with the 6-digit code", async () => {
    const { api } = await setup();
    const e = await beginTotp();
    expect(e.secret).toBe("JBSWY3DPEHPK3PXP");
    expect(e.uri).toMatch(/^otpauth:\/\/totp\//);
    await confirmTotp(e, "123456");
    expect(api.callsTo("POST", "/v1/mfa/verify")[0]?.body).toEqual({
      factorId: "factor-1",
      challengeId: "challenge-1",
      code: "123456",
    });
  });
});

describe("[FR-007] the check", () => {
  it("passkey: challenge, the OS prompt, verify as a request", async () => {
    const { api } = await setup(mfaStatus({ factor: "passkey" }));
    await checkWithPasskey();
    expect(fakePasskey.gets).toHaveLength(1);
    expect(api.callsTo("POST", "/v1/mfa/verify")[0]?.body).toMatchObject({
      challengeId: "challenge-2",
      passkey: { type: "request" },
    });
  });

  it("code: a fresh challenge for every try", async () => {
    const { api } = await setup(mfaStatus({ factor: "totp" }));
    await expect(checkWithCode("000000")).rejects.toMatchObject({ code: "mfa_invalid" });
    await checkWithCode("123456");
    expect(api.callsTo("POST", "/v1/mfa/challenge")).toHaveLength(2);
  });
});

describe("[R14] verify and the session", () => {
  it("pauses auto refresh around the call, sets the returned session, then resumes", async () => {
    const { auth } = await setup(mfaStatus({ factor: "totp" }));
    await checkWithCode("123456");
    expect(auth.refreshEvents).toEqual(["stop", "start"]);
    expect(auth.sessionsSet).toEqual([
      { accessToken: "fake-aal2-access", refreshToken: "fake-aal2-refresh" },
    ]);
  });

  it("a refused verify sets no session and still resumes refresh", async () => {
    const { auth } = await setup(mfaStatus({ factor: "totp" }));
    await expect(
      verify({ factorId: "factor-1", challengeId: "challenge-2", code: "999999" }),
    ).rejects.toMatchObject({ code: "mfa_invalid" });
    expect(auth.sessionsSet).toEqual([]);
    expect(auth.refreshEvents).toEqual(["stop", "start"]);
  });

  it("only ever calls our API (never gotrue's /factors)", async () => {
    const { api } = await setup(mfaStatus({ factor: "totp" }));
    await mfaApi.status();
    await checkWithCode("123456");
    for (const c of api.calls) expect(c.path).toMatch(/^\/v1\/mfa/);
  });
});
