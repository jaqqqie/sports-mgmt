import { describe, expect, it } from "vitest";
import {
  AcceptanceResponse,
  AcceptResponse,
  ActivityResponse,
  ChildDetail,
  ChildrenListResponse,
  CreateChildRequest,
  CreateInviteRequest,
  CreateInviteResponse,
  CreateProfileRequest,
  HandOffRequest,
  HealthResponse,
  LookupResponse,
  MeResponse,
  NoticeItem,
  PutPushRegistrationRequest,
  UpdateChildRequest,
  UpdateMeRequest,
} from "../src/index.js";

const u = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const at = "2026-11-29T10:00:00.000Z";

const child = {
  id: u(1),
  firstName: "Sam",
  lastName: "Doe",
  preferredName: null,
  dateOfBirth: "2016-04-02",
  myRole: "managing",
  guardians: [
    {
      guardianshipId: u(2),
      adultId: u(3),
      firstName: "Jane",
      lastName: "Doe",
      relationship: "mother",
      role: "managing",
      isMe: true,
    },
  ],
  openInvites: [
    {
      inviteId: u(4),
      inviteeName: "Bob",
      relationship: "father",
      status: "pending",
      expiresAt: at,
    },
  ],
  limits: { maxGuardiansAndInvites: 8, used: 2 },
  can: { invite: true, removeGuardians: true, handOff: true, leave: false },
};

describe("account [FR-006]", () => {
  it("MeResponse with and without profile", () => {
    const a = { authUserId: u(1), email: "a@b.co", profile: null };
    expect(MeResponse.parse(a)).toEqual(a);
    const b = {
      ...a,
      profile: { firstName: "J", lastName: "D", phone: "+14155550123", ageConfirmedAt: at },
    };
    expect(MeResponse.parse(b)).toEqual(b);
  });
  it("profile request requires isAdult literal true and version", () => {
    const ok = {
      firstName: " Jane ",
      lastName: "Doe",
      phone: "+14155550123",
      isAdult: true,
      ageAttestationVersion: "age18.v1",
    };
    expect(CreateProfileRequest.parse(ok).firstName).toBe("Jane");
    expect(CreateProfileRequest.safeParse({ ...ok, isAdult: false }).success).toBe(false);
    expect(CreateProfileRequest.safeParse({ ...ok, ageAttestationVersion: "v0" }).success).toBe(
      false,
    );
    expect(CreateProfileRequest.safeParse({ ...ok, phone: "4155550123" }).success).toBe(false);
    expect(CreateProfileRequest.safeParse({ ...ok, firstName: "   " }).success).toBe(false);
    expect(CreateProfileRequest.safeParse({ ...ok, lastName: "x".repeat(101) }).success).toBe(
      false,
    );
  });
  it("PATCH me needs at least one field", () => {
    expect(UpdateMeRequest.safeParse({}).success).toBe(false);
    expect(UpdateMeRequest.safeParse({ phone: "+14155550123" }).success).toBe(true);
  });
});

describe("children [FR-007] [FR-011] [FR-033]", () => {
  it("list and detail round-trip", () => {
    const list = {
      children: [
        { id: u(1), firstName: "Sam", lastName: "D", preferredName: null, myRole: "guardian" },
      ],
    };
    expect(ChildrenListResponse.parse(list)).toEqual(list);
    expect(ChildDetail.parse(child)).toEqual(child);
  });
  it("detail allows blank creator relationship (FR-033)", () => {
    const c = JSON.parse(JSON.stringify(child)) as typeof child;
    (c.guardians[0] as { relationship: string | null }).relationship = null;
    expect(ChildDetail.safeParse(c).success).toBe(true);
  });
  it("create child: optional relationship, null preferred name", () => {
    const base = { firstName: "Sam", lastName: "Doe", dateOfBirth: "2016-04-02" };
    expect(CreateChildRequest.safeParse(base).success).toBe(true);
    expect(
      CreateChildRequest.safeParse({ ...base, preferredName: null, myRelationship: null }).success,
    ).toBe(true);
    expect(CreateChildRequest.safeParse({ ...base, myRelationship: "aunt" }).success).toBe(false);
    expect(CreateChildRequest.safeParse({ ...base, dateOfBirth: "04/02/2016" }).success).toBe(
      false,
    );
  });
  it("update child: partial, null clears preferredName", () => {
    expect(UpdateChildRequest.parse({ preferredName: null })).toEqual({ preferredName: null });
    expect(UpdateChildRequest.safeParse({}).success).toBe(false);
  });
});

describe("activity [FR-027]", () => {
  it("parses name changes and DOB flag", () => {
    const r = {
      items: [
        {
          id: "123",
          at,
          actor: { kind: "adult", name: "Jane Doe", isMe: false },
          action: "child.updated",
          changes: [
            { field: "firstName", before: "Sam", after: "Samuel" },
            { field: "dateOfBirth", changed: true },
          ],
          subject: null,
        },
        { id: "124", at, actor: { kind: "system" }, action: "x", subject: { name: "Bob Roe" } },
      ],
      nextCursor: null,
    };
    expect(ActivityResponse.parse(r)).toEqual(r);
  });
});

describe("invites [FR-015] [FR-017]", () => {
  it("create request: email or phone contact", () => {
    const base = { inviteeName: "Bob", relationship: "father" };
    expect(
      CreateInviteRequest.safeParse({ ...base, contact: { kind: "email", value: "b@x.co" } })
        .success,
    ).toBe(true);
    expect(
      CreateInviteRequest.safeParse({ ...base, contact: { kind: "phone", value: "+14155550123" } })
        .success,
    ).toBe(true);
    expect(
      CreateInviteRequest.safeParse({ ...base, contact: { kind: "phone", value: "555" } }).success,
    ).toBe(false);
    expect(
      CreateInviteRequest.safeParse({ ...base, contact: { kind: "email", value: "nope" } }).success,
    ).toBe(false);
  });
  it("create response", () => {
    const r = {
      invite: {
        inviteId: u(4),
        inviteeName: "Bob",
        relationship: "father",
        status: "pending",
        expiresAt: at,
      },
      inviteUrl: "https://links.example.invalid/i#t=abc",
      shareMessage: "Jane invited you",
    };
    expect(CreateInviteResponse.parse(r)).toEqual(r);
  });
  it("lookup states; valid reveals only first names and relationship", () => {
    const v = {
      state: "valid",
      inviteId: u(4),
      inviterFirstName: "Jane",
      childFirstName: "Sam",
      relationship: "father",
    };
    expect(LookupResponse.parse(v)).toEqual(v);
    for (const state of ["invalid", "already_guardian", "own_invite"]) {
      expect(LookupResponse.parse({ state })).toEqual({ state });
    }
    expect(LookupResponse.safeParse({ state: "other" }).success).toBe(false);
  });
  it("accept and acceptance", () => {
    expect(AcceptResponse.parse({ state: "awaiting_confirmation" })).toBeTruthy();
    expect(AcceptResponse.safeParse({ state: "valid" }).success).toBe(false);
    const a = {
      inviteId: u(4),
      inviteeName: "Bob",
      relationship: "father",
      intendedContact: { kind: "email", value: "b@x.co" },
      accepter: { firstName: "B", lastName: "R", email: "b@x.co" },
      acceptedAt: at,
      expiresAt: at,
    };
    expect(AcceptanceResponse.parse(a)).toEqual(a);
  });
  it("hand-off body", () => {
    expect(HandOffRequest.safeParse({ toGuardianshipId: u(2) }).success).toBe(true);
    expect(HandOffRequest.safeParse({ toGuardianshipId: "x" }).success).toBe(false);
  });
});

describe("notices [FR-024] [FR-025]", () => {
  const n = {
    id: u(9),
    kind: "child_updated",
    audience: "guardian",
    createdAt: at,
    readAt: null,
    childId: u(1),
    inviteId: null,
    params: { actorName: "Jane", changedFields: ["firstName"] },
    target: { type: "child", childId: u(1) },
  };
  it("round-trips each target", () => {
    expect(NoticeItem.parse(n)).toEqual(n);
    expect(NoticeItem.safeParse({ ...n, target: { type: "none" } }).success).toBe(true);
    expect(
      NoticeItem.safeParse({ ...n, target: { type: "confirm_acceptance", inviteId: u(4) } })
        .success,
    ).toBe(true);
  });
  it("params reject denied keys", () => {
    for (const k of ["dateOfBirth", "email", "phone", "token"]) {
      expect(NoticeItem.safeParse({ ...n, params: { [k]: "x" } }).success).toBe(false);
    }
  });
});

describe("push registrations and health", () => {
  it("put body", () => {
    const b = { expoPushToken: "ExponentPushToken[x]", platform: "ios" };
    expect(PutPushRegistrationRequest.safeParse(b).success).toBe(true);
    expect(
      PutPushRegistrationRequest.safeParse({
        ...b,
        consentWordingVersion: "push.guardian_notices.v1",
      }).success,
    ).toBe(true);
    expect(PutPushRegistrationRequest.safeParse({ ...b, platform: "web" }).success).toBe(false);
    expect(
      PutPushRegistrationRequest.safeParse({ ...b, consentWordingVersion: "v2" }).success,
    ).toBe(false);
  });
  it("health", () => {
    expect(HealthResponse.parse({ ok: true, db: "ok" })).toBeTruthy();
  });
});
