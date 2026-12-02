import { describe, expect, it } from "vitest";
import {
  AcceptanceResponse,
  AcceptResponse,
  ActivityResponse,
  ADMIN_PUSH_CONSENT_WORDING_VERSION,
  AdminAcceptance,
  AdminDetail,
  AdminInviteAcceptResponse,
  AdminInviteCreateRequest,
  AdminInviteCreateResponse,
  AdminInviteLookupResponse,
  AdminReshareResponse,
  ArchivedSeasonsResponse,
  AuthenticationResponseJSON,
  ChildDetail,
  ChildrenListResponse,
  CopySourcesResponse,
  CreateChildRequest,
  CreateInviteRequest,
  CreateInviteResponse,
  CreateProfileRequest,
  Division,
  DivisionCreateRequest,
  DivisionUpdateRequest,
  EditConflict,
  HandOffRequest,
  HealthResponse,
  LookupResponse,
  MembershipParams,
  MeResponse,
  MfaChallengeResponse,
  MfaEnrollRequest,
  MfaEnrollResponse,
  MfaStatus,
  MfaVerifyRequest,
  MfaVerifyResponse,
  NOTICE_KINDS,
  NoticeItem,
  ORG_AUDIT_ACTIONS,
  OrgActivityResponse,
  OrgDetail,
  OrgsResponse,
  PutPushRegistrationRequest,
  RecordConsentRequest,
  RegistrationResponseJSON,
  SeasonCreateRequest,
  SeasonDetail,
  SeasonsSummary,
  SeasonUpdateRequest,
  Team,
  TeamCreateRequest,
  TeamParams,
  TeamUpdateRequest,
  UpdateChildRequest,
  UpdateMeRequest,
  VersionRequest,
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
    const a = { authUserId: u(1), email: "a@b.co", profile: null, admin: { orgCount: 0 } };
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
    organizationId: null,
    adminInviteId: null,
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
  it("002: kinds, admin audience, new params and targets", () => {
    expect(NOTICE_KINDS).toHaveLength(27);
    expect(NOTICE_KINDS.slice(12)[0]).toBe("admin_invite_sent");
    expect(NOTICE_KINDS.at(-1)).toBe("league_renamed");
    const a = {
      ...n,
      kind: "admin_mfa_reset",
      audience: "admin",
      childId: null,
      organizationId: u(5),
      params: {
        actorName: "Sports app team",
        orgName: "Chargers",
        method: "operator",
        actorKind: "operator",
      },
      target: { type: "admin_org", organizationId: u(5) },
    };
    expect(NoticeItem.parse(a)).toEqual(a);
    const c = {
      ...a,
      kind: "admin_acceptance_awaiting_confirmation",
      adminInviteId: u(6),
      target: { type: "confirm_admin_acceptance", organizationId: u(5), inviteId: u(6) },
    };
    expect(NoticeItem.parse(c)).toEqual(c);
    expect(NoticeItem.safeParse({ ...a, params: { method: "sms" } }).success).toBe(false);
    expect(NoticeItem.safeParse({ ...a, params: { email: "x" } }).success).toBe(false);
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
  it("consent request is a union on purpose", () => {
    const base = { installationId: u(1), channel: "push" };
    const g = {
      ...base,
      purpose: "guardian_notices",
      granted: false,
      consentWordingVersion: "push.guardian_notices.v1",
    };
    expect(RecordConsentRequest.safeParse(g).success).toBe(true);
    expect(RecordConsentRequest.safeParse({ ...g, granted: true }).success).toBe(false);
    const a = {
      ...base,
      purpose: "admin_notices",
      granted: true,
      consentWordingVersion: ADMIN_PUSH_CONSENT_WORDING_VERSION,
    };
    expect(ADMIN_PUSH_CONSENT_WORDING_VERSION).toBe("push.admin_notices.v1");
    expect(RecordConsentRequest.parse(a)).toEqual(a);
    expect(RecordConsentRequest.safeParse({ ...a, granted: false }).success).toBe(true);
    expect(
      RecordConsentRequest.safeParse({ ...a, consentWordingVersion: "push.guardian_notices.v1" })
        .success,
    ).toBe(false);
    expect(RecordConsentRequest.safeParse({ ...a, purpose: "marketing" }).success).toBe(false);
  });
  it("health", () => {
    expect(HealthResponse.parse({ ok: true, db: "ok" })).toBeTruthy();
  });
});

describe("mfa [FR-007..FR-011]", () => {
  const cred = {
    id: "AAAA",
    rawId: "AAAA",
    type: "public-key",
    response: { clientDataJSON: "e30", attestationObject: "oA" },
    clientExtensionResults: {},
  };
  const assertion = {
    id: "AAAA",
    rawId: "AAAA",
    type: "public-key",
    response: { clientDataJSON: "e30", authenticatorData: "AA", signature: "AA", userHandle: null },
    clientExtensionResults: {},
  };
  it("status", () => {
    const s = {
      adminOrgCount: 1,
      factor: { kind: "passkey" },
      check: { fresh: true, expiresAt: at },
      lockedUntil: null,
    };
    expect(MfaStatus.parse(s)).toEqual(s);
    const none = {
      adminOrgCount: 1,
      factor: null,
      check: { fresh: false, expiresAt: null },
      lockedUntil: at,
    };
    expect(MfaStatus.parse(none)).toEqual(none);
    // [FR-010] recovery codes were dropped (2026-12-01): the status carries no count
    expect("recoveryCodesRemaining" in MfaStatus.parse({ ...s, recoveryCodesRemaining: 10 })).toBe(
      false,
    );
    expect(MfaStatus.safeParse({ ...s, check: { fresh: false, expiresAt: at } }).success).toBe(
      false,
    );
  });
  it("enroll request and responses", () => {
    expect(MfaEnrollRequest.safeParse({ kind: "totp" }).success).toBe(true);
    expect(MfaEnrollRequest.safeParse({ kind: "sms" }).success).toBe(false);
    const p = {
      kind: "passkey",
      factorId: "f",
      challengeId: "c",
      creationOptions: {
        rp: { id: "links.example.invalid", name: "Sports app" },
        user: { id: "AAAA", name: "a@b.co", displayName: "a@b.co" },
        challenge: "AAAA",
        pubKeyCredParams: [{ type: "public-key", alg: -7 }],
        timeout: 60000,
      },
    };
    expect(MfaEnrollResponse.parse(p)).toEqual(p);
    const t = {
      kind: "totp",
      factorId: "f",
      challengeId: "c",
      totp: { uri: "otpauth://totp/x?secret=ABC", secret: "ABC" },
    };
    expect(MfaEnrollResponse.parse(t)).toEqual(t);
    expect(MfaEnrollResponse.safeParse({ ...t, totp: undefined }).success).toBe(false);
  });
  it("challenge response", () => {
    const p = {
      kind: "passkey",
      factorId: "f",
      challengeId: "c",
      requestOptions: {
        challenge: "AAAA",
        rpId: "x",
        allowCredentials: [{ id: "AA", type: "public-key" }],
      },
    };
    expect(MfaChallengeResponse.parse(p)).toEqual(p);
    const t = { kind: "totp", factorId: "f", challengeId: "c" };
    expect(MfaChallengeResponse.parse(t)).toEqual(t);
  });
  it("WebAuthn JSON is loose: unknown fields survive", () => {
    expect(RegistrationResponseJSON.parse({ ...cred, extra: 1 })).toMatchObject({ extra: 1 });
    expect(AuthenticationResponseJSON.parse(assertion)).toEqual(assertion);
    expect(AuthenticationResponseJSON.safeParse(cred).success).toBe(false);
  });
  it("verify: exactly one of passkey or code (code is six digits)", () => {
    const base = { factorId: "f", challengeId: "c" };
    expect(
      MfaVerifyRequest.safeParse({ ...base, passkey: { type: "create", credential: cred } })
        .success,
    ).toBe(true);
    expect(
      MfaVerifyRequest.safeParse({ ...base, passkey: { type: "request", credential: assertion } })
        .success,
    ).toBe(true);
    expect(
      MfaVerifyRequest.safeParse({ ...base, passkey: { type: "request", credential: cred } })
        .success,
    ).toBe(false);
    expect(MfaVerifyRequest.safeParse({ ...base, code: "123456" }).success).toBe(true);
    for (const code of ["12345", "1234567", "12345a", " 12345"]) {
      expect(MfaVerifyRequest.safeParse({ ...base, code }).success).toBe(false);
    }
    expect(MfaVerifyRequest.safeParse(base).success).toBe(false);
  });
  it("verify response: a session only, never recovery codes", () => {
    const session = { accessToken: "a", refreshToken: "r", expiresAt: 1767225600 };
    expect(MfaVerifyResponse.parse({ session })).toEqual({ session });
    expect(MfaVerifyResponse.parse({ session, recoveryCodes: ["x"] })).toEqual({ session });
  });
});

describe("admin [FR-012..FR-018] [FR-022]", () => {
  const member = {
    membershipId: u(10),
    adultId: u(11),
    firstName: "Hal",
    lastName: "Ng",
    isMe: true,
    since: at,
    secondStep: "set_up",
  };
  const invite = {
    inviteId: u(12),
    inviteeName: "Ida",
    status: "awaiting_confirmation",
    expiresAt: at,
    inviterName: "Sports app team",
  };
  const activity = {
    id: "9",
    at,
    actor: { kind: "operator" },
    action: "org.renamed",
    subject: null,
    changes: [{ field: "name", before: "Chargers", after: "Bolts" }],
    method: null,
    season: null,
    division: null,
    team: null,
    copied: null,
  };
  it("invite lookup states", () => {
    const v = {
      state: "valid",
      inviteId: u(12),
      inviter: { kind: "operator" },
      orgName: "Chargers",
      leagueName: "HCYFL",
      needsConfirmation: false,
    };
    expect(AdminInviteLookupResponse.parse(v)).toEqual(v);
    const w = { ...v, inviter: { kind: "adult", firstName: "Hal" }, needsConfirmation: true };
    expect(AdminInviteLookupResponse.parse(w)).toEqual(w);
    for (const state of ["invalid", "already_admin", "own_invite"]) {
      expect(AdminInviteLookupResponse.parse({ state })).toEqual({ state });
    }
    expect(AdminInviteLookupResponse.safeParse({ state: "other" }).success).toBe(false);
  });
  it("accept states", () => {
    for (const state of ["admin", "awaiting_confirmation", "already_admin"]) {
      expect(AdminInviteAcceptResponse.parse({ state })).toEqual({ state });
    }
    expect(AdminInviteAcceptResponse.safeParse({ state: "valid" }).success).toBe(false);
  });
  it("orgs and org detail", () => {
    const org = { id: u(20), name: "Chargers", league: { id: u(21), name: "HCYFL" } };
    expect(OrgsResponse.parse({ orgs: [org] })).toEqual({ orgs: [org] });
    const d = {
      ...org,
      admins: [member],
      openInvites: [invite],
      limits: { maxAdminsAndInvites: 10, used: 2 },
      activity: [activity],
      can: { invite: true, leave: false },
      seasons: { today: "2026-12-01", items: [], archivedCount: 0 },
    };
    expect(OrgDetail.parse(d)).toEqual(d);
    expect(OrgDetail.safeParse({ ...d, admins: [{ ...member, secondStep: "x" }] }).success).toBe(
      false,
    );
  });
  it("org activity: only org audit actions; actors", () => {
    const r = { items: [activity], nextCursor: null };
    expect(OrgActivityResponse.parse(r)).toEqual(r);
    expect(ORG_AUDIT_ACTIONS).toHaveLength(32);
    expect(
      OrgActivityResponse.safeParse({
        items: [{ ...activity, action: "child.updated" }],
        nextCursor: null,
      }).success,
    ).toBe(false);
    for (const actor of [{ kind: "adult", name: "Hal Ng", isMe: false }, { kind: "system" }]) {
      expect(
        OrgActivityResponse.safeParse({ items: [{ ...activity, actor }], nextCursor: null })
          .success,
      ).toBe(true);
    }
  });
  it("invite create request and response", () => {
    expect(
      AdminInviteCreateRequest.safeParse({
        inviteeName: "Ida",
        contact: { kind: "email", value: "i@x.co" },
      }).success,
    ).toBe(true);
    expect(
      AdminInviteCreateRequest.safeParse({
        inviteeName: "Ida",
        contact: { kind: "phone", value: "555" },
      }).success,
    ).toBe(false);
    const r = {
      invite: { ...invite, status: "pending" },
      inviteUrl: "https://links.example.invalid/a#t=x",
      shareMessage: "Hal invited you",
    };
    expect(AdminInviteCreateResponse.parse(r)).toEqual(r);
    const s = { inviteUrl: r.inviteUrl, shareMessage: "m", expiresAt: at };
    expect(AdminReshareResponse.parse(s)).toEqual(s);
  });
  it("acceptance and detail", () => {
    const a = {
      inviteId: u(12),
      organization: { id: u(20), name: "Chargers" },
      inviteeName: "Ida",
      intendedContact: { kind: "email", value: "i@x.co" },
      accepter: { firstName: "I", lastName: "K", email: "i@x.co" },
      acceptedAt: at,
      expiresAt: at,
    };
    expect(AdminAcceptance.parse(a)).toEqual(a);
    const d = { ...member, can: { remove: false, resetSecondStep: false, leave: true } };
    expect(AdminDetail.parse(d)).toEqual(d);
  });
  it("params", () => {
    expect(MembershipParams.safeParse({ orgId: u(1), membershipId: u(2) }).success).toBe(true);
    expect(MembershipParams.safeParse({ orgId: u(1) }).success).toBe(false);
  });
});

describe("seasons and divisions [004]", () => {
  const by = { name: "Marcus Lee", isMe: false };
  const team = {
    id: u(43),
    name: "3rd–4th Navy",
    divisionId: u(41),
    archived: null,
    version: 1,
    updatedAt: at,
    updatedBy: by,
    can: { edit: true, archive: true, delete: true, restore: false },
  };
  const division = {
    id: u(41),
    name: "3rd–4th",
    basis: "grade",
    rangeFrom: 3,
    rangeTo: 4,
    weightLimitLb: 100,
    version: 1,
    updatedAt: at,
    updatedBy: by,
    teams: [team],
    teamCount: 1,
    archivedTeamCount: 0,
    can: { addTeam: true, edit: true, remove: true },
  };
  const detail = {
    id: u(40),
    organizationId: u(20),
    name: "Fall 2027",
    sport: "tackle_football",
    startDate: "2027-08-03",
    endDate: "2027-11-14",
    ageAsOf: "2027-09-01",
    status: "current",
    today: "2027-09-10",
    archived: null,
    copiedFrom: { id: u(42), name: "Fall 2026" },
    version: 2,
    createdAt: at,
    updatedAt: at,
    updatedBy: null,
    divisions: [division],
    teamCount: 1,
    limits: { maxDivisions: 30, maxTeamsPerDivision: 20 },
    can: { edit: true, addDivision: true, archive: true, restore: false, delete: false },
  };
  const card = {
    id: u(40),
    name: "Fall 2027",
    sport: "tackle_football",
    startDate: "2027-08-03",
    endDate: "2027-11-14",
    status: "current",
    divisionCount: 1,
  };

  it("season detail, card summary and archived list round-trip", () => {
    expect(SeasonDetail.parse(detail)).toEqual(detail);
    const archived = { ...detail, archived: { at, by }, can: { ...detail.can, restore: true } };
    expect(SeasonDetail.parse(archived)).toEqual(archived);
    expect(SeasonDetail.safeParse({ ...detail, sport: "golf" }).success).toBe(false);
    expect(SeasonDetail.safeParse({ ...detail, status: "over" }).success).toBe(false);
    expect(SeasonDetail.safeParse({ ...detail, version: 0 }).success).toBe(false);
    const summary = { today: "2027-09-10", items: [card], archivedCount: 3 };
    expect(SeasonsSummary.parse(summary)).toEqual(summary);
    expect(ArchivedSeasonsResponse.parse({ items: [card] })).toEqual({ items: [card] });
  });

  it("copy sources", () => {
    const src = {
      id: u(42),
      name: "Fall 2026",
      startDate: "2026-08-04",
      archived: true,
      teamCount: 3,
      divisions: [
        {
          name: "K–2nd",
          basis: "grade",
          rangeFrom: 0,
          rangeTo: 2,
          weightLimitLb: 75,
          teamCount: 3,
        },
      ],
    };
    const r = { items: [src], preselectedId: u(42) };
    expect(CopySourcesResponse.parse(r)).toEqual(r);
    expect(CopySourcesResponse.parse({ items: [], preselectedId: null }).items).toEqual([]);
  });

  it("edit conflict carries the current season; the changer may be unknown", () => {
    const c = { changedBy: by, changedAt: at, current: detail };
    expect(EditConflict.parse(c)).toEqual(c);
    expect(EditConflict.safeParse({ ...c, changedBy: null }).success).toBe(true);
    expect(EditConflict.safeParse({ ...c, current: undefined }).success).toBe(false);
  });

  const create = {
    id: u(40),
    name: "  Fall 2027  ",
    sport: "tackle_football",
    startDate: "2027-08-03",
    endDate: "2027-11-14",
    ageAsOf: "2027-09-01",
    copyFromSeasonId: null,
    copyTeams: false,
  };
  it("season create request: trims, checks dates and end >= start", () => {
    expect(SeasonCreateRequest.parse(create).name).toBe("Fall 2027");
    expect(SeasonCreateRequest.safeParse({ ...create, copyFromSeasonId: u(42) }).success).toBe(
      true,
    );
    expect(SeasonCreateRequest.safeParse({ ...create, id: "x" }).success).toBe(false);
    expect(SeasonCreateRequest.safeParse({ ...create, name: "   " }).success).toBe(false);
    expect(SeasonCreateRequest.safeParse({ ...create, name: "x".repeat(61) }).success).toBe(false);
    expect(SeasonCreateRequest.safeParse({ ...create, startDate: "2027-02-30" }).success).toBe(
      false,
    );
    expect(SeasonCreateRequest.safeParse({ ...create, startDate: "1999-12-31" }).success).toBe(
      false,
    );
    expect(SeasonCreateRequest.safeParse({ ...create, endDate: "2100-01-01" }).success).toBe(false);
    expect(SeasonCreateRequest.safeParse({ ...create, endDate: "2027-08-03" }).success).toBe(true);
    const r = SeasonCreateRequest.safeParse({ ...create, endDate: "2027-08-02" });
    expect(r.success).toBe(false);
    if (!r.success) {
      expect(r.error.issues[0]).toMatchObject({ path: ["endDate"], message: "end_before_start" });
    }
    const { copyFromSeasonId: _omit, ...noCopy } = create;
    expect(SeasonCreateRequest.safeParse(noCopy).success).toBe(false);
  });

  it("copyTeams defaults to false and needs a copy source", () => {
    const { copyTeams: _omit, ...noFlag } = create;
    expect(SeasonCreateRequest.parse(noFlag).copyTeams).toBe(false);
    expect(
      SeasonCreateRequest.safeParse({ ...create, copyFromSeasonId: u(42), copyTeams: true })
        .success,
    ).toBe(true);
    const r = SeasonCreateRequest.safeParse({ ...create, copyTeams: true });
    expect(r.success).toBe(false);
    if (!r.success) {
      expect(r.error.issues[0]).toMatchObject({
        path: ["copyTeams"],
        message: "needs_copy_source",
      });
    }
  });

  it("team shapes and requests", () => {
    expect(TeamParams.parse({ orgId: u(20), seasonId: u(40), teamId: u(43) }).teamId).toBe(u(43));
    expect(Team.parse(team)).toEqual(team);
    const archived = { ...team, archived: { at, by }, can: { ...team.can, restore: true } };
    expect(Team.parse(archived)).toEqual(archived);
    expect(Team.safeParse({ ...team, version: 0 }).success).toBe(false);
    expect(Division.safeParse({ ...division, teams: undefined }).success).toBe(false);
    expect(TeamCreateRequest.parse({ id: u(43), name: "  Navy " }).name).toBe("Navy");
    expect(TeamCreateRequest.safeParse({ id: u(43), name: "   " }).success).toBe(false);
    expect(TeamCreateRequest.safeParse({ id: u(43), name: "x".repeat(40) }).success).toBe(true);
    expect(TeamCreateRequest.safeParse({ id: u(43), name: "x".repeat(41) }).success).toBe(false);
    expect(TeamCreateRequest.safeParse({ id: "x", name: "Navy" }).success).toBe(false);
    expect(TeamUpdateRequest.safeParse({ expectedVersion: 1, name: "Navy" }).success).toBe(true);
    expect(TeamUpdateRequest.safeParse({ expectedVersion: 1, divisionId: u(41) }).success).toBe(
      true,
    );
    expect(TeamUpdateRequest.safeParse({ expectedVersion: 1 }).success).toBe(false);
    expect(TeamUpdateRequest.safeParse({ name: "Navy" }).success).toBe(false);
    expect(TeamUpdateRequest.safeParse({ expectedVersion: 1, name: "x".repeat(41) }).success).toBe(
      false,
    );
  });

  it("season update and version requests", () => {
    expect(SeasonUpdateRequest.safeParse({ expectedVersion: 2, name: "Fall" }).success).toBe(true);
    expect(SeasonUpdateRequest.safeParse({ expectedVersion: 2 }).success).toBe(false);
    expect(SeasonUpdateRequest.safeParse({ name: "Fall" }).success).toBe(false);
    expect(SeasonUpdateRequest.safeParse({ expectedVersion: 0, name: "Fall" }).success).toBe(false);
    expect(
      SeasonUpdateRequest.safeParse({ expectedVersion: 2, endDate: "2027-13-01" }).success,
    ).toBe(false);
    expect(VersionRequest.safeParse({ expectedVersion: 1 }).success).toBe(true);
    expect(VersionRequest.safeParse({}).success).toBe(false);
  });

  const add = {
    id: u(41),
    name: " 3rd–4th ",
    basis: "grade",
    rangeFrom: 3,
    rangeTo: 4,
    weightLimitLb: 100,
  };
  it("division create request: range within the basis, from <= to, weight 40-300 or null", () => {
    expect(DivisionCreateRequest.parse(add).name).toBe("3rd–4th");
    expect(DivisionCreateRequest.safeParse({ ...add, weightLimitLb: null }).success).toBe(true);
    expect(
      DivisionCreateRequest.safeParse({ ...add, basis: "age", rangeFrom: 3, rangeTo: 19 }).success,
    ).toBe(true);
    expect(DivisionCreateRequest.safeParse({ ...add, rangeTo: 13 }).success).toBe(false);
    expect(DivisionCreateRequest.safeParse({ ...add, basis: "age", rangeFrom: 2 }).success).toBe(
      false,
    );
    expect(DivisionCreateRequest.safeParse({ ...add, rangeFrom: 5 }).success).toBe(false);
    expect(DivisionCreateRequest.safeParse({ ...add, weightLimitLb: 39 }).success).toBe(false);
    expect(DivisionCreateRequest.safeParse({ ...add, weightLimitLb: 301 }).success).toBe(false);
    expect(DivisionCreateRequest.safeParse({ ...add, weightLimitLb: 100.5 }).success).toBe(false);
    expect(DivisionCreateRequest.safeParse({ ...add, name: "x".repeat(41) }).success).toBe(false);
    const r = DivisionCreateRequest.safeParse({ ...add, rangeFrom: 5 });
    if (!r.success) expect(r.error.issues[0]).toMatchObject({ path: ["rangeTo"] });
  });

  it("division update request: a range change sends basis, from and to together", () => {
    expect(
      DivisionUpdateRequest.safeParse({ expectedVersion: 1, weightLimitLb: null }).success,
    ).toBe(true);
    expect(DivisionUpdateRequest.safeParse({ expectedVersion: 1, name: "5th" }).success).toBe(true);
    expect(DivisionUpdateRequest.safeParse({ expectedVersion: 1 }).success).toBe(false);
    expect(DivisionUpdateRequest.safeParse({ name: "5th" }).success).toBe(false);
    expect(
      DivisionUpdateRequest.safeParse({
        expectedVersion: 1,
        basis: "grade",
        rangeFrom: 3,
        rangeTo: 5,
      }).success,
    ).toBe(true);
    expect(DivisionUpdateRequest.safeParse({ expectedVersion: 1, rangeTo: 5 }).success).toBe(false);
    expect(
      DivisionUpdateRequest.safeParse({
        expectedVersion: 1,
        basis: "grade",
        rangeFrom: 5,
        rangeTo: 3,
      }).success,
    ).toBe(false);
    expect(
      DivisionUpdateRequest.safeParse({
        expectedVersion: 1,
        basis: "age",
        rangeFrom: 2,
        rangeTo: 3,
      }).success,
    ).toBe(false);
  });

  it("the error envelope may carry a conflict", async () => {
    const { ApiErrorSchema } = await import("../src/errors.js");
    const e = {
      error: {
        code: "edit_conflict",
        message: "Someone else changed this first.",
        conflict: { changedBy: null, changedAt: at, current: detail },
      },
    };
    expect(ApiErrorSchema.parse(e)).toEqual(e);
  });
});

describe("org activity with seasons [004]", () => {
  const base = {
    id: "10",
    at,
    actor: { kind: "adult", name: "Marcus Lee", isMe: false },
    subject: null,
    method: null,
    season: { name: "Fall 2028" },
    division: { name: "5th" },
    team: null,
    copied: null,
  };
  it("accepts the new actions, field changes and range values", () => {
    const items = [
      {
        ...base,
        action: "division.updated",
        changes: [{ field: "weightLimitLb", before: 120, after: 125 }],
      },
      {
        ...base,
        action: "division.updated",
        changes: [{ field: "weightLimitLb", before: null, after: 125 }],
      },
      {
        ...base,
        action: "division.updated",
        changes: [
          {
            field: "range",
            before: { basis: "grade", from: 3, to: 4 },
            after: { basis: "grade", from: 3, to: 5 },
          },
        ],
      },
      {
        ...base,
        action: "season.updated",
        division: null,
        changes: [{ field: "endDate", before: "2027-11-14", after: "2027-11-21" }],
      },
      {
        ...base,
        action: "season.created",
        division: null,
        changes: [],
        copied: { fromName: "Fall 2027", divisionCount: 4, teamCount: 8 },
      },
      {
        ...base,
        action: "team.updated",
        team: { name: "5th White" },
        changes: [
          { field: "name", before: "3rd White", after: "5th White" },
          { field: "division", before: "3rd", after: "5th" },
        ],
      },
    ];
    for (const item of items) {
      expect(OrgActivityResponse.parse({ items: [item], nextCursor: null }).items[0]).toEqual(item);
    }
    for (const action of ORG_AUDIT_ACTIONS.slice(-13)) {
      expect(
        OrgActivityResponse.safeParse({
          items: [{ ...base, action, changes: [] }],
          nextCursor: null,
        }).success,
      ).toBe(true);
    }
  });
  it("rejects unknown fields and missing season/division/team/copied", () => {
    const { team: _t, ...noTeam } = { ...base, action: "team.added", changes: [] };
    expect(OrgActivityResponse.safeParse({ items: [noTeam], nextCursor: null }).success).toBe(
      false,
    );
    const bad = {
      ...base,
      action: "division.updated",
      changes: [{ field: "colour", before: "a", after: "b" }],
    };
    expect(OrgActivityResponse.safeParse({ items: [bad], nextCursor: null }).success).toBe(false);
    const { copied: _c, ...noCopied } = { ...base, action: "season.created", changes: [] };
    expect(OrgActivityResponse.safeParse({ items: [noCopied], nextCursor: null }).success).toBe(
      false,
    );
  });
});
