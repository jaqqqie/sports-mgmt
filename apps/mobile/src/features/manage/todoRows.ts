import type { OrgDetail, PermissionKey, SeasonDetail, StaffPage } from "@sm/contracts";
import { TODO } from "./wording";

/** One org's reads, as far as they have answered (`undefined`: not here yet, failed, or not allowed). */
export type OrgReads = {
  orgId: string;
  orgName: string;
  /** `OrgSummary.permissions` (the org list): known before the org's own read answers. */
  permissions: readonly PermissionKey[];
  detail: OrgDetail | undefined;
  staff: StaffPage | undefined;
  /** The org's current and upcoming seasons that have answered. */
  seasons: readonly SeasonDetail[];
};

export type TodoRow =
  | { kind: "signups"; id: string; orgId: string; orgName: string; seasonId: string; title: string }
  | { kind: "confirm"; id: string; orgId: string; orgName: string; inviteId: string; title: string }
  | { kind: "staffInvites"; id: string; orgId: string; orgName: string; title: string };

/** Sign-ups with no team in a season: those needing a division plus those placed in a division with no team (010's `noTeamTotal`). */
export function noTeamCount(season: SeasonDetail): number {
  const needsDivision = season.registration?.needsDivisionCount ?? 0;
  return season.divisions.reduce((n, d) => n + (d.noTeamCount ?? 0), needsDivision);
}

/**
 * The To do rows (020 US1 AS-3), per org in the order given (name order): (a) per current or upcoming season, sign-ups with no team
 * (`registrations.read`); (b) per admin or staff invite accepted and waiting for an admin's confirmation, "Confirm <name>"
 * (`staff.manage`); (c) the org's staff invites not answered yet, one row (`staff.read`). Only from reads already made; nothing new.
 */
export function todoRows(orgs: readonly OrgReads[]): TodoRow[] {
  const rows: TodoRow[] = [];
  for (const o of orgs) {
    const can = (p: PermissionKey) => (o.detail?.permissions ?? o.permissions).includes(p);
    const base = { orgId: o.orgId, orgName: o.orgName };
    if (can("registrations.read")) {
      for (const s of o.seasons) {
        if (s.status === "ended" || s.archived) continue;
        const n = noTeamCount(s);
        if (n > 0)
          rows.push({
            kind: "signups",
            id: `signups-${s.id}`,
            seasonId: s.id,
            title: TODO.signUps(s.name, n),
            ...base,
          });
      }
    }
    if (can("staff.manage")) {
      const waiting = [
        ...(o.detail?.openInvites ?? []).filter((i) => i.status === "awaiting_confirmation"),
        ...(o.staff?.invites ?? []).filter((i) => i.status === "awaiting_confirmation"),
      ];
      const seen = new Set<string>();
      for (const i of waiting) {
        if (seen.has(i.inviteId)) continue;
        seen.add(i.inviteId);
        rows.push({
          kind: "confirm",
          id: `confirm-${i.inviteId}`,
          inviteId: i.inviteId,
          title: TODO.confirm(i.inviteeName),
          ...base,
        });
      }
    }
    if (can("staff.read") && o.staff) {
      const pending = o.staff.invites.filter((i) => i.status === "pending").length;
      if (pending > 0)
        rows.push({
          kind: "staffInvites",
          id: `staff-invites-${o.orgId}`,
          title: TODO.staffInvites(pending),
          ...base,
        });
    }
  }
  return rows;
}
