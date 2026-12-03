/**
 * T050 [US1/US4] The pending-invite action sheet for a staff invite (`@/features/admin/InviteRowActions`): the sheet names the
 * team and place the invite is for (`org-invite-team-line`, e.g. "3rd–4th White · Head coach", the position's own label from
 * the role's data), an admin invite has no such line, and Share again / Revoke still work. The sheet is opened from the org
 * page and the Staff page; the 002 behaviours are in `admin-org-page.test.tsx`.
 * Ids: org-invite-sheet, org-invite-team-line, org-invite-share-again, org-invite-revoke, org-invite-revoke-confirm.
 */
import { describe, expect, it, jest } from "@jest/globals";
import type { StaffInviteRow } from "@sm/contracts";
import { InviteRowActions } from "@/features/admin/InviteRowActions";
import { allText, itIsAccessibleLargest, newApi, press, textOf } from "../_support";
import { AID, adminWorld, chargers, pendingInvite } from "../admin-fixtures";
import { createFakeDevice, renderApp } from "../render";
import { role } from "../staff-support";

const COACH = role({
  key: "coach",
  label: "Coach",
  pluralLabel: "Coaches",
  positions: { head: "Head coach", assistant: "Assistant" },
  permissions: ["own_teams.read"],
});
const TEAM_MANAGER = role({ key: "team_manager", label: "Team manager", scope: "team" });

const staffInvite = (over: Partial<StaffInviteRow> = {}): StaffInviteRow => ({
  ...pendingInvite({ inviteeName: "Ashley Moore" }),
  roleKey: COACH.key,
  team: {
    id: "e1000000-0000-4000-8000-000000000003",
    name: "3rd–4th White",
    seasonId: "5e000000-0000-4000-8000-000000000027",
  },
  position: "head",
  ...over,
});

const world = () => ({
  ...adminWorld([chargers({ openInvites: [pendingInvite()] })]),
  roles: [COACH, TEAM_MANAGER],
});
const open = (
  invite: StaffInviteRow | ReturnType<typeof pendingInvite>,
  { onClose = jest.fn(), ...extra }: Record<string, unknown> & { onClose?: () => void } = {},
) =>
  renderApp(<InviteRowActions orgId={AID.org1} invite={invite} onClose={onClose} />, {
    api: newApi(world()),
    ...extra,
  });

describe("[US4] the team line", () => {
  it("a staff invite says which team and place it is for, with the position's own label", async () => {
    const r = await open(staffInvite());
    expect(textOf(r.byTestId("org-invite-team-line"))).toBe("3rd–4th White · Head coach");
  });

  it("an assistant invite uses the assistant label from the role", async () => {
    const r = await open(staffInvite({ position: "assistant" }));
    expect(textOf(r.byTestId("org-invite-team-line"))).toBe("3rd–4th White · Assistant");
  });

  it("a role with no positions shows the team alone (SC-005: a role that is only data)", async () => {
    const r = await open(staffInvite({ roleKey: TEAM_MANAGER.key, position: null }));
    expect(textOf(r.byTestId("org-invite-team-line"))).toBe("3rd–4th White");
  });

  it("an admin invite has no team line", async () => {
    const r = await open(pendingInvite());
    expect(r.queryByTestId("org-invite-team-line")).toBeNull();
    expect(allText(r)).toContain("Invite for Dee Park");
  });
});

describe("[US1] still a pending-invite sheet", () => {
  it("Share again makes a new link and opens the share sheet", async () => {
    const device = createFakeDevice();
    const r = await open(pendingInvite(), { device });
    await press(r, "org-invite-share-again");
    expect(r.api.callsTo("POST", `/v1/admin/invites/${AID.invite1}/reshare`)).toHaveLength(1);
    expect(device.share.calls).toHaveLength(1);
  });

  it("Revoke asks first, then revokes, and the sheet closes", async () => {
    const onClose = jest.fn();
    const r = await open(pendingInvite(), { onClose });
    await press(r, "org-invite-revoke");
    expect(r.api.callsTo("POST", /revoke$/)).toEqual([]);
    await press(r, "org-invite-revoke-confirm");
    expect(r.api.callsTo("POST", `/v1/admin/invites/${AID.invite1}/revoke`)).toHaveLength(1);
    expect(onClose).toHaveBeenCalled();
  });
});

itIsAccessibleLargest("[FR-023] [SC-008]", "a staff invite's sheet", (v) => open(staffInvite(), v));
