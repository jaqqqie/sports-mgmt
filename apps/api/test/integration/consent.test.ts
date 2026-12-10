// areas: notices
/** POST /v1/consent (FR-034, Principle VII): the pre-prompt "no" is recorded without a push token. */
import { PUSH_CONSENT_WORDING_VERSION } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { World } from "./_harness.js";
import { expectError } from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await w.close();
});

const WORDING = PUSH_CONSENT_WORDING_VERSION;

describe("POST /v1/consent", () => {
  it("records a declined consent with no registration, and the dispatcher would not send", async () => {
    const a = await w.signIn("consent-a");
    const res = await a.post("/v1/consent", {
      installationId: a.installationId,
      channel: "push",
      purpose: "guardian_notices",
      granted: false,
      consentWordingVersion: WORDING,
    });
    expect(res.status).toBe(204);
    const rows = await w.sql<{ granted: boolean; wording_version: string }>(
      "select granted, wording_version from app.consent_event where adult_id = $1 and installation_id = $2",
      [a.userId, a.installationId],
    );
    expect(rows).toEqual([{ granted: false, wording_version: WORDING }]);
    const regs = await w.sql("select 1 from app.push_registration where adult_id = $1", [a.userId]);
    expect(regs).toHaveLength(0);
  });

  it("is append-only: a second answer adds a row", async () => {
    const a = await w.signIn("consent-b");
    const body = {
      installationId: a.installationId,
      channel: "push",
      purpose: "guardian_notices",
      granted: false,
      consentWordingVersion: WORDING,
    };
    expect((await a.post("/v1/consent", body)).status).toBe(204);
    expect((await a.post("/v1/consent", body)).status).toBe(204);
    const rows = await w.sql("select 1 from app.consent_event where adult_id = $1", [a.userId]);
    expect(rows).toHaveLength(2);
  });

  it("rejects a yes, another channel, a bad body, no token and no profile", async () => {
    const a = await w.signIn("consent-c");
    const ok = {
      installationId: a.installationId,
      channel: "push",
      purpose: "guardian_notices",
      granted: false,
      consentWordingVersion: WORDING,
    };
    expectError(await a.post("/v1/consent", { ...ok, granted: true }), 422, "validation_failed");
    expectError(await a.post("/v1/consent", { ...ok, channel: "sms" }), 422, "validation_failed");
    expectError(await a.post("/v1/consent", { installationId: "x" }), 422, "validation_failed");
    expectError(await a.post("/v1/consent", ok, { token: null }), 401, "unauthenticated");
    const none = await w.signIn("consent-d", { profile: false });
    expectError(await none.post("/v1/consent", ok), 409, "profile_required");
    const rows = await w.sql("select 1 from app.consent_event where adult_id = $1", [a.userId]);
    expect(rows).toHaveLength(0);
  });
});
