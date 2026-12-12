/**
 * 020 [US1 AS-3] `todoRows` (`@/features/manage/todoRows`): sign-ups with no team per current and upcoming season (needs a division +
 * placed with no team), singular and plural wording, "Confirm <name>" for admin and staff invites waiting for confirmation (once each),
 * one row for the staff invites not answered, permissions (Edge "Permissions"), and orgs in the order given.
 */
import { describe, expect, it } from "@jest/globals";
import type { OrgDetail, SeasonDetail, StaffPage } from "@sm/contracts";
import { noTeamCount, type OrgReads, todoRows } from "@/features/manage/todoRows";

const season = (over: Partial<SeasonDetail>): SeasonDetail =>
  ({
    id: "s1",
    name: "Fall 2027",
    status: "current",
    archived: null,
    registration: { needsDivisionCount: 2 },
    divisions: [{ noTeamCount: 3 }, { noTeamCount: 4 }, { noTeamCount: null }],
    ...over,
  }) as unknown as SeasonDetail;
const invite = (id: string, name: string, status: "pending" | "awaiting_confirmation") => ({
  inviteId: id,
  inviteeName: name,
  status,
  expiresAt: "2027-08-20T10:00:00.000Z",
  inviterName: "Alice Rivera",
});
const ALL = ["season_setup.read", "staff.read", "staff.manage", "registrations.read"] as const;
const org = (over: Partial<OrgReads> = {}): OrgReads => ({
  orgId: "o1",
  orgName: "Boerne Youth Chargers",
  permissions: [...ALL],
  detail: {
    permissions: [...ALL],
    openInvites: [
      invite("a1", "Sam Ortega", "awaiting_confirmation"),
      invite("a2", "Dee Park", "pending"),
    ],
  } as unknown as OrgDetail,
  staff: {
    invites: [
      { ...invite("s1", "Ray Dawson", "pending"), roleKey: "coach", team: null, position: null },
      { ...invite("s2", "Jo Lee", "pending"), roleKey: "coach", team: null, position: null },
      {
        ...invite("s3", "Ashley Moore", "awaiting_confirmation"),
        roleKey: "coach",
        team: null,
        position: null,
      },
    ],
  } as unknown as StaffPage,
  seasons: [season({})],
  ...over,
});

describe("noTeamCount", () => {
  it("adds those needing a division to those placed with no team (null counts as 0)", () => {
    expect(noTeamCount(season({}))).toBe(9);
    expect(noTeamCount(season({ registration: null }))).toBe(7);
  });
});

describe("todoRows", () => {
  it("one org: sign-ups, each invite to confirm, then the staff invites row", () => {
    expect(todoRows([org()]).map((r) => r.title)).toEqual([
      "Fall 2027: 9 sign-ups with no team",
      "Confirm Sam Ortega",
      "Confirm Ashley Moore",
      "2 staff invites waiting for an answer",
    ]);
  });

  it("singulars: 1 sign-up, 1 staff invite", () => {
    const one = org({
      seasons: [season({ registration: { needsDivisionCount: 1 } as never, divisions: [] })],
      staff: { invites: [{ ...invite("s1", "Ray Dawson", "pending") }] } as unknown as StaffPage,
    });
    expect(todoRows([one]).map((r) => r.title)).toEqual([
      "Fall 2027: 1 sign-up with no team",
      "Confirm Sam Ortega",
      "1 staff invite waiting for an answer",
    ]);
  });

  it("no row for a season with none, an ended season or an archived one", () => {
    const rows = todoRows([
      org({
        seasons: [
          season({ id: "a", registration: { needsDivisionCount: 0 } as never, divisions: [] }),
          season({ id: "b", status: "ended" }),
          season({ id: "c", archived: { at: "2027-01-01T00:00:00.000Z", by: null } }),
        ],
      }),
    ]);
    expect(rows.filter((r) => r.kind === "signups")).toEqual([]);
  });

  it("an invite in both reads is one row", () => {
    const both = org({
      staff: {
        invites: [{ ...invite("a1", "Sam Ortega", "awaiting_confirmation") }],
      } as unknown as StaffPage,
    });
    expect(todoRows([both]).filter((r) => r.kind === "confirm")).toHaveLength(1);
  });

  it("permissions: no registrations.read, no sign-ups; no staff.manage, no Confirm; no staff.read, no staff invites row", () => {
    const perms = (p: string[]) =>
      org({
        permissions: p as never,
        detail: { ...org().detail, permissions: p } as unknown as OrgDetail,
      });
    expect(todoRows([perms(["season_setup.read", "staff.read"])]).map((r) => r.kind)).toEqual([
      "staffInvites",
    ]);
    expect(todoRows([perms(["registrations.read"])]).map((r) => r.kind)).toEqual(["signups"]);
  });

  it("before the org's own read answers, the org list's permissions decide", () => {
    expect(todoRows([org({ detail: undefined, staff: undefined })]).map((r) => r.kind)).toEqual([
      "signups",
    ]);
  });

  it("several orgs: rows grouped by org, in the order given, each carrying its org", () => {
    const rows = todoRows([org(), org({ orgId: "o2", orgName: "Comfort Colts" })]);
    expect(rows.map((r) => r.orgName)).toEqual([
      ...Array(4).fill("Boerne Youth Chargers"),
      ...Array(4).fill("Comfort Colts"),
    ]);
  });
});
