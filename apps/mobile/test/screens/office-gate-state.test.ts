/**
 * T013 [FR-009, R7] `gateStateFor` takes `receivesUpdates` (`GateInput.receivesUpdates: boolean`, from `GET /v1/me` `admin.receivesUpdates`).
 * A person who receives no admin updates (a registrar or treasurer) goes check -> open with no admin-updates prompt; an admin, and an admin who is
 * also office staff, keep the prompt. Everything before the prompt is 002's, unchanged.
 */
import { describe, expect, it } from "@jest/globals";
import { gateStateFor } from "@/features/admin/gateState";
import { mfaStatus } from "../fake-api/mfa";

const NOW = Date.parse("2027-08-10T12:00:00.000Z");
const gate = (over: Record<string, unknown>) =>
  gateStateFor({
    status: mfaStatus({ factor: "passkey", fresh: true }),
    promptAnswered: false,
    now: NOW,
    receivesUpdates: true,
    ...over,
  } as never);

describe("[FR-009] the admin-updates prompt only for people who receive admin updates", () => {
  it("an admin (receivesUpdates) who has not answered is asked after the check", () => {
    expect(gate({ receivesUpdates: true, promptAnswered: false })).toEqual({ name: "prompt" });
  });
  it("a registrar or treasurer (no admin updates) is never asked: check passed, open", () => {
    expect(gate({ receivesUpdates: false, promptAnswered: false })).toEqual({ name: "open" });
  });
  it("an admin who is also a registrar still receives updates, so is still asked once", () => {
    // `receivesUpdates` is one boolean: any admin role in any org makes it true (data-model §4)
    expect(gate({ receivesUpdates: true, promptAnswered: false })).toEqual({ name: "prompt" });
  });
  it("answered or not, a person with no admin updates opens; an admin who answered opens", () => {
    expect(gate({ receivesUpdates: false, promptAnswered: true })).toEqual({ name: "open" });
    expect(gate({ receivesUpdates: true, promptAnswered: true })).toEqual({ name: "open" });
  });
});

describe("[002] everything before the prompt is unchanged, whatever receivesUpdates says", () => {
  for (const receivesUpdates of [true, false]) {
    it(`receivesUpdates ${receivesUpdates}: no factor is setup, a stale check is check, no status is loading`, () => {
      expect(gate({ receivesUpdates, status: mfaStatus() })).toEqual({ name: "setup" });
      expect(gate({ receivesUpdates, status: mfaStatus({ factor: "passkey" }) })).toEqual({
        name: "check",
        kind: "passkey",
        lockedUntil: null,
      });
      expect(gate({ receivesUpdates, status: undefined })).toEqual({ name: "loading" });
    });
  }
  it("a lock from the service still shows on the check state", () => {
    const until = new Date(NOW + 10 * 60_000).toISOString();
    expect(
      gate({ receivesUpdates: false, status: mfaStatus({ factor: "totp", lockedUntil: until }) }),
    ).toEqual({
      name: "check",
      kind: "totp",
      lockedUntil: until,
    });
  });
});
