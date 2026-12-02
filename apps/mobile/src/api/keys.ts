/** TanStack Query keys. One place, so cache surgery (404 on a child) finds everything. */
export const queryKeys = {
  me: ["me"] as const,
  children: ["children"] as const,
  child: (childId: string) => ["children", childId] as const,
  childActivity: (childId: string) => ["children", childId, "activity"] as const,
  notices: ["notices"] as const,
  notice: (noticeId: string) => ["notices", noticeId] as const,
  acceptance: (inviteId: string) => ["invites", inviteId, "acceptance"] as const,
  // 002: MFA status (read by the Admin gate), the caller's orgs, one org and what hangs off it.
  mfa: ["mfa"] as const,
  // The list key is not a prefix of any per-org key (and vice versa): touching one never touches the other.
  adminOrgs: ["admin", "orgs", "list"] as const,
  org: (orgId: string) => ["admin", "orgs", orgId] as const,
  orgActivity: (orgId: string) => ["admin", "orgs", orgId, "activity"] as const,
  adminDetail: (orgId: string, membershipId: string) =>
    ["admin", "orgs", orgId, "admins", membershipId] as const,
  // 004: seasons sit under the org key, so 002's `removeQueries({ queryKey: org(orgId) })` drops them too.
  season: (orgId: string, seasonId: string) =>
    ["admin", "orgs", orgId, "seasons", seasonId] as const,
  archivedSeasons: (orgId: string) => ["admin", "orgs", orgId, "seasons", "archived"] as const,
  copySources: (orgId: string) => ["admin", "orgs", orgId, "seasons", "copy-sources"] as const,
  adminAcceptance: (inviteId: string) => ["admin", "invites", inviteId, "acceptance"] as const,
};
