/**
 * Fixture data for the mobile tests, typed by `@sm/contracts` (type-only imports, so jest never
 * loads the package at runtime).
 *
 * Shape follows the spike-S1 / data-model test world (`tests.seed_households()`):
 *   Household 1 (split): Alice is managing for C1 (Sam) and C2 (Maya); Bob is a guardian of C1 ONLY.
 *   Household 2: Dana is managing for C3 (Jordan); Evan holds a pending invite, Fay accepted.
 * Quirks kept on purpose: C1 has a preferred name, C2 does not; Alice's own relationship on C2 is
 * null (FR-033, "Guardian"); a child whose name ends in "s" (possessive); C3 is another tenant's
 * child that Alice and Bob must never see.
 */
import type {
  AcceptanceResponse,
  ActivityItem,
  ChildDetail,
  GuardianView,
  MeResponse,
  NoticeItem,
  OpenInviteView,
} from "@sm/contracts";

export const ID = {
  alice: "a1111111-1111-4111-8111-111111111111",
  bob: "b2222222-2222-4222-8222-222222222222",
  dana: "d3333333-3333-4333-8333-333333333333",
  c1: "c1111111-0000-4000-8000-000000000001",
  c2: "c2222222-0000-4000-8000-000000000002",
  c3: "c3333333-0000-4000-8000-000000000003",
  gAliceC1: "91111111-0000-4000-8000-0000000000a1",
  gBobC1: "92222222-0000-4000-8000-0000000000b1",
  gAliceC2: "93333333-0000-4000-8000-0000000000a2",
  invite1: "e1111111-0000-4000-8000-000000000001",
  invite2: "e2222222-0000-4000-8000-000000000002",
  notice1: "f1111111-0000-4000-8000-000000000001",
  notice2: "f2222222-0000-4000-8000-000000000002",
  notice3: "f3333333-0000-4000-8000-000000000003",
  notice4: "f4444444-0000-4000-8000-000000000004",
} as const;

/** A well-formed 43-char invite token (contracts/links.md). Fake; never a real one. */
export const INVITE_TOKEN = "T0kenForTestsOnly_aaaaaaaaaaaaaaaaaaaaaaaa1";
export const TODAY = "2026-11-29";
export const PHONE_E164 = "+14155552671";
export const PHONE_TYPED = "(415) 555-2671";

export const aliceMe: MeResponse = {
  authUserId: "00000000-0000-4000-8000-0000000000a1",
  email: "alice.rivera@example.test",
  profile: {
    firstName: "Alice",
    lastName: "Rivera",
    phone: PHONE_E164,
    ageConfirmedAt: "2026-11-01T10:00:00.000Z",
  },
  admin: { orgCount: 0, leagueCount: 0, receivesUpdates: false },
  teams: { count: 0, memberOrgCount: 0 },
};

export const newUserMe: MeResponse = {
  authUserId: "00000000-0000-4000-8000-0000000000ff",
  email: "new.parent@example.test",
  profile: null,
  admin: { orgCount: 0, leagueCount: 0, receivesUpdates: false },
  teams: { count: 0, memberOrgCount: 0 },
};

const alice = (relationship: GuardianView["relationship"], isMe: boolean): GuardianView => ({
  guardianshipId: ID.gAliceC1,
  adultId: ID.alice,
  firstName: "Alice",
  lastName: "Rivera",
  relationship,
  role: "managing",
  isMe,
});
const bob = (isMe: boolean): GuardianView => ({
  guardianshipId: ID.gBobC1,
  adultId: ID.bob,
  firstName: "Bob",
  lastName: "Rivera",
  relationship: "father",
  role: "guardian",
  isMe,
});

function withLimits(c: Omit<ChildDetail, "limits">): ChildDetail {
  return {
    ...c,
    limits: { maxGuardiansAndInvites: 8, used: c.guardians.length + c.openInvites.length },
  };
}

/** C1 "Sam Rivera" (preferred "Sammy") seen by Alice, the managing guardian. Two guardians. */
export function c1AsAlice(over: Partial<ChildDetail> = {}): ChildDetail {
  return {
    ...withLimits({
      id: ID.c1,
      firstName: "Sam",
      lastName: "Rivera",
      preferredName: "Sammy",
      dateOfBirth: "2016-04-02",
      myRole: "managing",
      guardians: [alice("mother", true), bob(false)],
      openInvites: [],
      can: { invite: true, removeGuardians: true, handOff: true, leave: false },
    }),
    ...over,
  };
}

/** The same child seen by Bob, a non-managing guardian: same data, no controls (US2-10). */
export function c1AsBob(over: Partial<ChildDetail> = {}): ChildDetail {
  return {
    ...withLimits({
      id: ID.c1,
      firstName: "Sam",
      lastName: "Rivera",
      preferredName: "Sammy",
      dateOfBirth: "2016-04-02",
      myRole: "guardian",
      guardians: [alice("mother", false), bob(true)],
      openInvites: [],
      can: { invite: false, removeGuardians: false, handOff: false, leave: true },
    }),
    ...over,
  };
}

/** C2 "Maya": Alice is the only guardian, relationship left blank (FR-033), no preferred name. */
export function c2AsAlice(over: Partial<ChildDetail> = {}): ChildDetail {
  return {
    ...withLimits({
      id: ID.c2,
      firstName: "Maya",
      lastName: "Rivera",
      preferredName: null,
      dateOfBirth: "2019-09-30",
      myRole: "managing",
      guardians: [{ ...alice(null, true), guardianshipId: ID.gAliceC2 }],
      openInvites: [],
      can: { invite: true, removeGuardians: true, handOff: false, leave: false },
    }),
    ...over,
  };
}

export function openInvite(over: Partial<OpenInviteView> = {}): OpenInviteView {
  return {
    inviteId: ID.invite1,
    inviteeName: "Carlos Mendez",
    relationship: "grandparent",
    status: "pending",
    expiresAt: "2026-12-06T10:00:00.000Z",
    ...over,
  };
}

/** A child at the limit: 3 guardians + 5 open invites = 8 (FR-023). */
export function c1AtLimit(): ChildDetail {
  const base = c1AsAlice();
  const extra: GuardianView = {
    guardianshipId: "94444444-0000-4000-8000-0000000000c1",
    adultId: "00000000-0000-4000-8000-0000000000c1",
    firstName: "Gina",
    lastName: "Rivera",
    relationship: "grandparent",
    role: "guardian",
    isMe: false,
  };
  const invites = [1, 2, 3, 4, 5].map((n) =>
    openInvite({
      inviteId: `e000000${n}-0000-4000-8000-00000000000${n}`,
      inviteeName: `Guest ${n}`,
    }),
  );
  return withLimits({
    ...base,
    guardians: [...base.guardians, extra],
    openInvites: invites,
    can: { ...base.can, invite: false },
  });
}

export function activityItem(over: Partial<ActivityItem> = {}): ActivityItem {
  return {
    id: "1001",
    at: "2026-11-28T09:30:00.000Z",
    actor: { kind: "adult", name: "Bob Rivera", isMe: false },
    action: "child.updated",
    changes: [{ field: "firstName", before: "Sam", after: "Samuel" }],
    subject: null,
    ...over,
  };
}

/** Newest first. The DOB item carries no values (contracts/api.md: flag only). */
export function activityFeed(count = 7): ActivityItem[] {
  const items: ActivityItem[] = [
    activityItem({
      id: "1007",
      at: "2026-11-29T08:00:00.000Z",
      changes: [{ field: "dateOfBirth", changed: true }],
    }),
    activityItem({ id: "1006", at: "2026-11-28T18:00:00.000Z" }),
    activityItem({
      id: "1005",
      at: "2026-11-28T12:00:00.000Z",
      actor: { kind: "adult", name: "Alice Rivera", isMe: true },
      changes: [{ field: "preferredName", before: null, after: "Sammy" }],
    }),
    activityItem({
      id: "1004",
      at: "2026-11-27T12:00:00.000Z",
      action: "guardian.invited",
      changes: [],
      subject: { name: "Carlos Mendez" },
    }),
    activityItem({
      id: "1003",
      at: "2026-11-26T12:00:00.000Z",
      action: "child.created",
      changes: [],
      actor: { kind: "adult", name: "Alice Rivera", isMe: true },
    }),
    activityItem({ id: "1002", at: "2026-11-25T12:00:00.000Z" }),
    activityItem({ id: "1001", at: "2026-11-24T12:00:00.000Z" }),
  ];
  return items.slice(0, count);
}

export function notice(over: Partial<NoticeItem> = {}): NoticeItem {
  return {
    id: ID.notice1,
    kind: "child_updated",
    audience: "guardian",
    createdAt: "2026-11-29T08:00:00.000Z",
    readAt: null,
    childId: ID.c1,
    inviteId: null,
    organizationId: null,
    adminInviteId: null,
    params: { actorName: "Bob Rivera", childFirstName: "Sam", changedFields: ["firstName"] },
    target: { type: "child", childId: ID.c1 },
    ...over,
  };
}

/** Alice (managing) is told Carlos accepted; the target opens the confirm screen (FR-018). */
export function awaitingConfirmationNotice(over: Partial<NoticeItem> = {}): NoticeItem {
  return notice({
    id: ID.notice2,
    kind: "acceptance_awaiting_confirmation",
    audience: "managing",
    inviteId: ID.invite1,
    params: { actorName: "Carlos Mendez", childFirstName: "Sam", relationship: "grandparent" },
    target: { type: "confirm_acceptance", inviteId: ID.invite1 },
    ...over,
  });
}

/** Gus was removed from C1 by Alice: the notice persists, the child is no longer visible (FR-025). */
export function removedNotice(over: Partial<NoticeItem> = {}): NoticeItem {
  return notice({
    id: ID.notice3,
    kind: "guardian_removed",
    audience: "subject",
    params: { actorName: "Alice Rivera", childFirstName: "Sam", subjectName: "Gus Rivera" },
    target: { type: "none" },
    ...over,
  });
}

export const acceptance: AcceptanceResponse = {
  inviteId: ID.invite1,
  inviteeName: "Carlos Mendez",
  relationship: "grandparent",
  intendedContact: { kind: "email", value: "carlos.invited@example.test" },
  // The accepter signed in with a DIFFERENT email than the one the invite was meant for:
  // that is exactly the case the managing guardian must be able to spot (FR-018).
  accepter: { firstName: "Carla", lastName: "Mendes", email: "carla.mendes@example.test" },
  acceptedAt: "2026-11-29T09:00:00.000Z",
  expiresAt: "2026-12-06T09:00:00.000Z",
};

/** 012: an admin is told a message was reported; the target opens the report page. */
export const CHAT_REPORT_ID = "c1000000-0000-4000-8000-000000000001";
export function chatReportNotice(over: Partial<NoticeItem> = {}): NoticeItem {
  const organizationId = "0a000000-0000-4000-8000-000000000001";
  return notice({
    id: "f1000000-0000-4000-8000-0000000000c1",
    kind: "admin_chat_post_reported",
    audience: "admin",
    childId: null,
    organizationId,
    params: { orgName: "Boerne Youth Chargers", teamName: "3rd–4th Navy" },
    target: { type: "chat_report", organizationId, reportId: CHAT_REPORT_ID },
    ...over,
  });
}
