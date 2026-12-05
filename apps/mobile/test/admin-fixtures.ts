/**
 * Fixture data for the 002 admin screens, typed by `@sm/contracts` (type-only imports).
 * World: Alice administers the Boerne Youth Chargers (league HCYFL) with Hal Okafor; a second org, the
 * Comfort Colts, exists for the "several orgs" root. Invite tokens are fake, 43 chars.
 */
import type {
  AdminAcceptance,
  AdminInviteRow,
  AdminRow,
  MeResponse,
  NoticeItem,
  OrgActivityItem,
  OrgDetail,
  PermissionKey,
} from "@sm/contracts";
import { userEvent } from "@testing-library/react-native";
import type { FakeWorld } from "./_helpers";
import { type AdminWorld, recomputeOrg } from "./fake-api/admin";
import { DEFAULT_TODAY } from "./fake-api/seasons";
import { aliceMe, notice } from "./fixtures";
import { role } from "./staff-support";

export const AID = {
  league: "1ea00000-0000-4000-8000-000000000001",
  org1: "0a000000-0000-4000-8000-000000000001",
  org2: "0a000000-0000-4000-8000-000000000002",
  mAlice: "ab000000-0000-4000-8000-0000000000a1",
  mHal: "ab000000-0000-4000-8000-0000000000b1",
  hal: "00000000-0000-4000-8000-0000000000b1",
  invite1: "ad000000-0000-4000-8000-000000000001",
  invite2: "ad000000-0000-4000-8000-000000000002",
  notice1: "fa000000-0000-4000-8000-000000000001",
} as const;

/** A well-formed 43-char admin invite token. Fake. */
export const ADMIN_TOKEN = "AdminTokenForTestsOnly_".padEnd(43, "x");

/** What an org admin holds by default (every admin-area permission; a coach's `own_teams.read` is not one). */
export const ADMIN_PERMISSIONS = [
  "season_setup.read",
  "season_setup.manage",
  "staff.read",
  "staff.manage",
  "activity.read",
  "admin_mfa.manage",
] as const satisfies readonly PermissionKey[];

export const adminMe = (orgCount = 1): MeResponse => ({
  ...aliceMe,
  admin: { orgCount, leagueCount: 0, receivesUpdates: orgCount > 0 },
});

export const aliceRow: AdminRow = {
  membershipId: AID.mAlice,
  adultId: "00000000-0000-4000-8000-0000000000a1",
  firstName: "Alice",
  lastName: "Rivera",
  isMe: true,
  since: "2026-11-20T10:00:00.000Z",
  secondStep: "set_up",
};
export const halRow: AdminRow = {
  membershipId: AID.mHal,
  adultId: AID.hal,
  firstName: "Hal",
  lastName: "Okafor",
  isMe: false,
  since: "2026-11-25T10:00:00.000Z",
  secondStep: "set_up",
};

export function pendingInvite(over: Partial<AdminInviteRow> = {}): AdminInviteRow {
  return {
    inviteId: AID.invite1,
    inviteeName: "Dee Park",
    status: "pending",
    expiresAt: "2026-12-06T10:00:00.000Z",
    inviterName: "Alice Rivera",
    ...over,
  };
}

export function orgActivityItem(over: Partial<OrgActivityItem> = {}): OrgActivityItem {
  return {
    id: "3001",
    at: "2026-11-28T09:30:00.000Z",
    actor: { kind: "adult", name: "Hal Okafor", isMe: false },
    action: "admin_invite.created",
    subject: { name: "Dee Park" },
    changes: [],
    method: null,
    season: null,
    division: null,
    team: null,
    copied: null,
    staff: null,
    registration: null,
    ...over,
  };
}

/** Newest first. */
export function orgActivityFeed(count = 7): OrgActivityItem[] {
  const all: OrgActivityItem[] = [
    orgActivityItem({ id: "3007", at: "2026-11-29T08:00:00.000Z" }),
    orgActivityItem({
      id: "3006",
      at: "2026-11-28T18:00:00.000Z",
      actor: { kind: "adult", name: "Alice Rivera", isMe: true },
      action: "admin.mfa_enrolled",
      subject: null,
      method: "passkey",
    }),
    orgActivityItem({
      id: "3005",
      at: "2026-11-28T12:00:00.000Z",
      actor: { kind: "operator" },
      action: "admin_invite.accepted_direct",
      subject: { name: "Alice Rivera" },
    }),
    orgActivityItem({
      id: "3004",
      at: "2026-11-27T12:00:00.000Z",
      action: "admin.mfa_reset",
      method: "co_admin",
    }),
    orgActivityItem({ id: "3003", at: "2026-11-26T12:00:00.000Z", action: "admin_invite.revoked" }),
    orgActivityItem({ id: "3002", at: "2026-11-25T12:00:00.000Z", action: "admin.removed" }),
    orgActivityItem({ id: "3001", at: "2026-11-24T12:00:00.000Z" }),
  ];
  return all.slice(0, count);
}

/** An org with no seasons, as of the fake API's default today (`DEFAULT_TODAY`, 2027-08-10). */
export const emptySeasons = (): OrgDetail["seasons"] => ({
  today: DEFAULT_TODAY,
  items: [],
  archivedCount: 0,
});

/** The Chargers as Alice sees them: two admins, no open invites, five activity items on the page. */
export function chargers(over: Partial<OrgDetail> = {}): OrgDetail {
  return recomputeOrg({
    id: AID.org1,
    name: "Boerne Youth Chargers",
    league: { id: AID.league, name: "HCYFL" },
    admins: [aliceRow, halRow],
    openInvites: [],
    limits: { maxAdminsAndInvites: 10, used: 2 },
    activity: orgActivityFeed(5),
    can: { invite: true, leave: true },
    seasons: emptySeasons(),
    permissions: [...ADMIN_PERMISSIONS],
    staff: null,
    ...over,
  });
}

export function colts(): OrgDetail {
  return recomputeOrg({
    id: AID.org2,
    name: "Comfort Colts",
    league: { id: AID.league, name: "HCYFL" },
    admins: [{ ...aliceRow, membershipId: "ab000000-0000-4000-8000-0000000000a2" }],
    openInvites: [],
    limits: { maxAdminsAndInvites: 10, used: 1 },
    activity: [],
    can: { invite: true, leave: false },
    seasons: emptySeasons(),
    permissions: [...ADMIN_PERMISSIONS],
    staff: null,
  });
}

/** An org at the limit: 4 admins + 6 open invites = 10. */
export function chargersAtLimit(): OrgDetail {
  const more: AdminRow[] = [3, 4].map((n) => ({
    ...halRow,
    membershipId: `ab000000-0000-4000-8000-00000000000${n}`,
    adultId: `00000000-0000-4000-8000-00000000000${n}`,
    firstName: `Extra${n}`,
  }));
  const invites = [1, 2, 3, 4, 5, 6].map((n) =>
    pendingInvite({
      inviteId: `ad000000-0000-4000-8000-00000000010${n}`,
      inviteeName: `Guest ${n}`,
    }),
  );
  return chargers({ admins: [aliceRow, halRow, ...more], openInvites: invites });
}

export const adminAcceptance: AdminAcceptance = {
  inviteId: AID.invite1,
  organization: { id: AID.org1, name: "Boerne Youth Chargers" },
  inviteeName: "Dee Park",
  intendedContact: { kind: "email", value: "dee.invited@example.test" },
  // Signed in with a different email than the invite was meant for: the case an admin must spot.
  accepter: { firstName: "Dana", lastName: "Parks", email: "dana.parks@example.test" },
  acceptedAt: "2026-11-29T09:00:00.000Z",
  expiresAt: "2026-12-06T09:00:00.000Z",
  role: { key: "org_admin", label: "Admin" },
  team: null,
  position: null,
};

export function adminNotice(over: Partial<NoticeItem> = {}): NoticeItem {
  return notice({
    id: AID.notice1,
    kind: "admin_removed",
    audience: "admin",
    childId: null,
    organizationId: AID.org1,
    params: {
      actorName: "Hal Okafor",
      orgName: "Boerne Youth Chargers",
      subjectName: "Alice Rivera",
    },
    target: { type: "admin_org", organizationId: AID.org1 },
    ...over,
  });
}

/** The admin role definition the Admins card and the backup-admin card invite with (`GET /v1/roles`; 006 item 5). */
export const ADMIN_ROLE = role({
  key: "org_admin",
  label: "Admin",
  pluralLabel: "Admins",
  description: "Everything: seasons, teams, people and settings.",
  needsMfa: true,
  scope: "org",
  invitable: true,
  isAdmin: true,
  positions: null,
  sortOrder: 10,
  permissions: [
    "season_setup.read",
    "season_setup.manage",
    "staff.read",
    "staff.manage",
    "activity.read",
  ],
});

/** A world where Alice administers `orgs` (default: the Chargers). */
export function adminWorld(
  orgs: OrgDetail[] = [chargers()],
  over: Partial<AdminWorld> = {},
): Partial<FakeWorld> {
  return {
    me: adminMe(orgs.length),
    roles: [ADMIN_ROLE],
    admin: { orgs, activity: {}, acceptances: {}, lookups: {}, ...over },
  };
}

/** The rows with a repeated test id (one id per row, as the flows use them): the one whose label matches. */
export function rowByLabel(
  r: import("./_helpers").RenderedApp,
  testID: string,
  label: RegExp,
): ReturnType<import("./_helpers").RenderedApp["byTestId"]> {
  const hit = r.view
    .getAllByTestId(testID)
    .find((n) => label.test(String(n.props.accessibilityLabel ?? "")));
  if (!hit) throw new Error(`No ${testID} with a label matching ${label}`);
  return hit;
}

/** Press the row `rowByLabel` finds, then settle. */
export async function pressRow(
  r: import("./_helpers").RenderedApp,
  testID: string,
  label: RegExp,
): Promise<void> {
  await userEvent.press(rowByLabel(r, testID, label));
  await r.settle();
}
