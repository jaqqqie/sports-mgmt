/**
 * 008a "an org can stand alone" (specs/008-league-layer T008, contracts/api.md "Changed schemas").
 * Kept in its own file so the 007 pins in api.test.ts stay green until T004 lands; T004 then edits those three pin sites to the values asserted here
 * (NOTICE_KINDS 34 -> 35 with `slice(27)`, ORG_AUDIT_ACTIONS 39 -> 40 with `slice(-7)` and the `slice(-13)` loop) and may fold this file back in.
 */
import { describe, expect, it } from "vitest";
import {
  AdminInviteLookupResponse,
  CoachTeamDetail,
  NOTICE_KINDS,
  NoticeItem,
  NoticeParams,
  ORG_AUDIT_ACTIONS,
  OrgActivityResponse,
  OrgDetail,
  OrgsResponse,
} from "../src/index.js";

const u = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const at = "2026-12-04T10:00:00.000Z";

describe("[FR-007] the league of an org is optional in every response that carries it", () => {
  const org = { id: u(20), name: "Wimberley Youth Football", permissions: ["season_setup.read"] };

  it("OrgSummary: league is {id, name} or null; absent or an empty object is not accepted", () => {
    const inLeague = { ...org, league: { id: u(21), name: "HCYFL" } };
    const standalone = { ...org, league: null };
    expect(OrgsResponse.parse({ orgs: [inLeague, standalone] })).toEqual({
      orgs: [inLeague, standalone],
    });
    expect(OrgsResponse.safeParse({ orgs: [org] }).success).toBe(false);
    expect(OrgsResponse.safeParse({ orgs: [{ ...org, league: {} }] }).success).toBe(false);
  });

  it("OrgDetail.league is {id, name} or null", () => {
    const field = OrgDetail.shape.league;
    expect(field.safeParse({ id: u(21), name: "HCYFL" }).success).toBe(true);
    expect(field.safeParse(null).success).toBe(true);
    expect(field.safeParse(undefined).success).toBe(false);
    expect(field.safeParse({ id: u(21) }).success).toBe(false);
  });

  it("AdminInviteLookupResponse (valid): leagueName is a string or null", () => {
    const v = {
      state: "valid",
      inviteId: u(12),
      inviter: { kind: "operator" },
      orgName: "Wimberley Youth Football",
      leagueName: null,
      needsConfirmation: false,
      role: {
        key: "org_admin",
        label: "Admin",
        description: "Runs the organization.",
        needsMfa: true,
        isAdmin: true,
        scope: "org",
      },
      team: null,
    };
    expect(AdminInviteLookupResponse.parse(v)).toEqual(v);
    const withLeague = { ...v, leagueName: "HCYFL" };
    expect(AdminInviteLookupResponse.parse(withLeague)).toEqual(withLeague);
    const { leagueName: _l, ...missing } = v;
    expect(AdminInviteLookupResponse.safeParse(missing).success).toBe(false);
  });

  it("CoachTeamDetail.leagueName is a string or null (null, not the empty string, for no league)", () => {
    const field = CoachTeamDetail.shape.leagueName;
    expect(field.safeParse("HCYFL").success).toBe(true);
    expect(field.safeParse(null).success).toBe(true);
    expect(field.safeParse(undefined).success).toBe(false);
  });
});

describe("[FR-005, FR-006] org_league_changed notices", () => {
  const n = {
    id: u(1),
    kind: "org_league_changed",
    audience: "admin",
    createdAt: at,
    readAt: null,
    childId: null,
    inviteId: null,
    organizationId: u(20),
    adminInviteId: null,
    params: {
      actorName: "Sports app team",
      actorKind: "operator",
      orgName: "Round Rock Youth Football",
      oldName: "Central Texas Youth Football League",
      newName: "Hill Country Youth Football and Cheer",
    },
    target: { type: "admin_org", organizationId: u(20) },
  };

  it("NOTICE_KINDS has 51 entries; org_league_changed keeps its place at 34, the five registration kinds (009) and the three team kinds (010) follow", () => {
    expect(NOTICE_KINDS).toHaveLength(51);
    expect(NOTICE_KINDS[34]).toBe("org_league_changed");
    expect(NOTICE_KINDS.slice(35, 40)).toEqual([
      "registration_made",
      "registration_withdrawn",
      "registration_placed",
      "registration_moved",
      "registration_removed",
    ]);
    expect(NOTICE_KINDS.slice(26, 27)).toEqual(["league_renamed"]);
    expect(NOTICE_KINDS.slice(27, 35)).toEqual([
      "staff_confirmed",
      "staff_assigned",
      "staff_position_changed",
      "staff_unassigned",
      "staff_removed",
      "staff_invite_rejected",
      "staff_role_removed",
      "org_league_changed",
    ]);
  });

  it("a notice of the new kind parses with orgName, oldName and newName; the old or the new name may be absent", () => {
    expect(NoticeItem.parse(n)).toEqual(n);
    const { oldName: _o, ...added } = n.params;
    expect(NoticeItem.parse({ ...n, params: added }).params).toEqual(added);
    const { newName: _n, ...left } = n.params;
    expect(NoticeItem.parse({ ...n, params: left }).params).toEqual(left);
  });

  it("NoticeParams stay strict: no new key was added for this kind", () => {
    expect(NoticeParams.safeParse({ ...n.params, leagueId: u(5) }).success).toBe(false);
    expect(NoticeParams.safeParse({ ...n.params, league: null }).success).toBe(false);
  });
});

describe("[FR-005, FR-006] org.league_changed in org activity", () => {
  const base = {
    id: "12",
    at,
    actor: { kind: "operator" },
    subject: null,
    method: null,
    season: null,
    division: null,
    team: null,
    copied: null,
    staff: null,
    registration: null,
  };

  it("ORG_AUDIT_ACTIONS has 55 entries; org.league_changed keeps its place at 39 (staff.role_removed before it), the eight registration actions (009) follow", () => {
    expect(ORG_AUDIT_ACTIONS).toHaveLength(55);
    expect(ORG_AUDIT_ACTIONS[39]).toBe("org.league_changed");
    expect(ORG_AUDIT_ACTIONS[38]).toBe("staff.role_removed");
    expect(ORG_AUDIT_ACTIONS.slice(32, 40)).toEqual([
      "admin_invite.closed_already_on_team",
      "staff.assigned",
      "staff.position_changed",
      "staff.unassigned",
      "staff.stepped_down",
      "staff.removed",
      "staff.role_removed",
      "org.league_changed",
    ]);
  });

  it("an item of the new action carries field `league` with the league names, null for none", () => {
    const join = {
      ...base,
      action: "org.league_changed",
      changes: [{ field: "league", before: null, after: "Central Texas Youth Football League" }],
    };
    const leave = {
      ...base,
      action: "org.league_changed",
      changes: [{ field: "league", before: "Hill Country Youth Football and Cheer", after: null }],
    };
    const move = {
      ...base,
      action: "org.league_changed",
      changes: [{ field: "league", before: "A League", after: "B League" }],
    };
    for (const item of [join, leave, move]) {
      expect(OrgActivityResponse.parse({ items: [item], nextCursor: null }).items[0]).toEqual(item);
    }
    expect(
      OrgActivityResponse.safeParse({
        items: [{ ...base, action: "org.league_changed", changes: [{ field: "leagueId" }] }],
        nextCursor: null,
      }).success,
    ).toBe(false);
  });

  it("every action of the list, the new one included, parses as an item", () => {
    for (const action of ORG_AUDIT_ACTIONS.slice(-21)) {
      expect(
        OrgActivityResponse.safeParse({
          items: [{ ...base, action, changes: [] }],
          nextCursor: null,
        }).success,
        action,
      ).toBe(true);
    }
  });
});
