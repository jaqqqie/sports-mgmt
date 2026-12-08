/**
 * T031 [US1] Sign-out clears the chat drafts (`@/auth/session`, `@/features/chat/drafts`).
 * Plan R21 and "Shared interfaces" (drafts live in memory on the phone, kept across tabs but not across an app kill; `clearDrafts()` is
 * called by `src/auth/session.ts` on sign-out, so an unsent message never shows to the next adult on the phone), spec "Leaving controls"
 * (a draft is kept for that room on that phone, unsent), Principle II (no leftover personal text after sign-out).
 * Every way the session ends locally clears them: `signOut("local")`, `signOut("global")`, `sessionExpired()` (a 401 a refresh did not
 * fix), and the 30-day inactivity sign-out at launch. A draft is keyed by adult and room: another adult's draft is not this adult's.
 */
import { beforeEach, describe, expect, it } from "@jest/globals";
import { enforceInactivityLimit, sessionExpired, signOut, touchLastActive } from "@/auth/session";
import { clearDrafts, getDraft, setDraft } from "@/features/chat/drafts";
import { createFakeAuth } from "../fake-api/auth";
import { createFakeDevice } from "../fake-api/device";
import { harness } from "../fake-api/harness";

const ALICE = "00000000-0000-4000-8000-0000000000a1";
const TEAM = "e1000000-0000-4000-8000-000000000001";
const OTHER_TEAM = "e1000000-0000-4000-8000-000000000002";
const NOW = Date.UTC(2027, 8, 6, 12);
const DAY = 24 * 60 * 60 * 1000;

beforeEach(() => {
  harness.auth = createFakeAuth();
  harness.device = createFakeDevice();
  clearDrafts();
  setDraft(ALICE, TEAM, "Half a thought");
  setDraft(ALICE, OTHER_TEAM, "Another one");
});

describe("drafts (the shared interface)", () => {
  it("get returns what set stored, per adult and room; an unknown pair is the empty string", () => {
    expect(getDraft(ALICE, TEAM)).toBe("Half a thought");
    expect(getDraft(ALICE, OTHER_TEAM)).toBe("Another one");
    expect(getDraft("00000000-0000-4000-8000-0000000000b2", TEAM)).toBe("");
  });

  it("setting the empty string clears that draft only", () => {
    setDraft(ALICE, TEAM, "");
    expect(getDraft(ALICE, TEAM)).toBe("");
    expect(getDraft(ALICE, OTHER_TEAM)).toBe("Another one");
  });

  it("clearDrafts drops every draft", () => {
    clearDrafts();
    expect([getDraft(ALICE, TEAM), getDraft(ALICE, OTHER_TEAM)]).toEqual(["", ""]);
  });
});

describe("[R21] a sign-out clears every draft", () => {
  it("local sign-out", async () => {
    await signOut("local");
    expect([getDraft(ALICE, TEAM), getDraft(ALICE, OTHER_TEAM)]).toEqual(["", ""]);
  });

  it("global sign-out", async () => {
    await signOut("global");
    expect([getDraft(ALICE, TEAM), getDraft(ALICE, OTHER_TEAM)]).toEqual(["", ""]);
  });

  it("a local sign-out whose `before` step failed still clears them (the phone is signed out)", async () => {
    await signOut("local", async () => {
      throw new Error("offline");
    });
    expect(getDraft(ALICE, TEAM)).toBe("");
  });

  it("the session expiring (a 401 that a refresh did not fix)", async () => {
    await sessionExpired();
    expect(getDraft(ALICE, TEAM)).toBe("");
  });

  it("the 30-day inactivity sign-out at launch", async () => {
    await touchLastActive(NOW - 31 * DAY);
    expect(await enforceInactivityLimit(NOW)).toBe(true);
    expect(getDraft(ALICE, TEAM)).toBe("");
  });

  it("a launch that does not sign out keeps them", async () => {
    await touchLastActive(NOW - 2 * DAY);
    expect(await enforceInactivityLimit(NOW)).toBe(false);
    expect(getDraft(ALICE, TEAM)).toBe("Half a thought");
  });
});
