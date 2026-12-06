/** TanStack Query keys. One place, so cache surgery (404 on a child) finds everything. */
export const queryKeys = {
  me: ["me"] as const,
  children: ["children"] as const,
  child: (childId: string) => ["children", childId] as const,
  childActivity: (childId: string) => ["children", childId, "activity"] as const,
  // 009: the child's Seasons card sits under the child key, so losing the child drops it too.
  childRegistrations: (childId: string) => ["children", childId, "registrations"] as const,
  // 009: the registration link page, by its code (a signed-in adult's own children included).
  registrationLink: (code: string) => ["registration-link", code] as const,
  notices: ["notices"] as const,
  notice: (noticeId: string) => ["notices", noticeId] as const,
  acceptance: (inviteId: string) => ["invites", inviteId, "acceptance"] as const,
  // 002: MFA status (read by the Admin gate), the caller's orgs, one org and what hangs off it.
  mfa: ["mfa"] as const,
  // The list key is not a prefix of any per-org key (and vice versa): touching one never touches the other.
  adminOrgs: ["admin", "orgs", "list"] as const,
  // 008b: leagues keep to the same rule (the list key is no prefix of a league key), and `league(id)` is the id's own cache.
  adminLeagues: ["admin", "leagues", "list"] as const,
  league: (leagueId: string) => ["admin", "leagues", leagueId] as const,
  leagueActivity: (leagueId: string) => ["admin", "leagues", leagueId, "activity"] as const,
  org: (orgId: string) => ["admin", "orgs", orgId] as const,
  orgActivity: (orgId: string) => ["admin", "orgs", orgId, "activity"] as const,
  adminDetail: (orgId: string, membershipId: string) =>
    ["admin", "orgs", orgId, "admins", membershipId] as const,
  // 004: seasons sit under the org key, so 002's `removeQueries({ queryKey: org(orgId) })` drops them too.
  season: (orgId: string, seasonId: string) =>
    ["admin", "orgs", orgId, "seasons", seasonId] as const,
  // 009: registrations hang under the season key, so a deleted season (`removeQueries`) drops them too.
  seasonRegistrations: (orgId: string, seasonId: string) =>
    ["admin", "orgs", orgId, "seasons", seasonId, "registrations"] as const,
  registration: (orgId: string, seasonId: string, registrationId: string) =>
    ["admin", "orgs", orgId, "seasons", seasonId, "registrations", registrationId] as const,
  // 010: a division's roster sits under the season key too (a deleted season drops it); the team page, Add players and the
  // division page read their counts from this one entry.
  divisionRoster: (orgId: string, seasonId: string, divisionId: string) =>
    ["admin", "orgs", orgId, "seasons", seasonId, "division", divisionId, "roster"] as const,
  archivedSeasons: (orgId: string) => ["admin", "orgs", orgId, "seasons", "archived"] as const,
  copySources: (orgId: string) => ["admin", "orgs", orgId, "seasons", "copy-sources"] as const,
  adminAcceptance: (inviteId: string) => ["admin", "invites", inviteId, "acceptance"] as const,
  // 006: role definitions, then staff and people under the org key (002's `removeQueries({ queryKey: org(orgId) })` drops
  // them too), and the coach's own teams.
  roles: ["roles"] as const,
  staffAll: (orgId: string) => ["admin", "orgs", orgId, "staff"] as const,
  staff: (orgId: string, seasonId?: string) =>
    ["admin", "orgs", orgId, "staff", seasonId ?? "default"] as const,
  personAll: (orgId: string) => ["admin", "orgs", orgId, "people"] as const,
  person: (orgId: string, adultId: string) => ["admin", "orgs", orgId, "people", adultId] as const,
  myTeams: ["teams"] as const,
  myTeam: (teamId: string) => ["teams", teamId] as const,
};
