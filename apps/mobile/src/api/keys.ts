/** TanStack Query keys. One place, so cache surgery (404 on a child) finds everything. */
export const queryKeys = {
  me: ["me"] as const,
  children: ["children"] as const,
  child: (childId: string) => ["children", childId] as const,
  childActivity: (childId: string) => ["children", childId, "activity"] as const,
  // 009: the child's Seasons card sits under the child key, so losing the child drops it too.
  childRegistrations: (childId: string) => ["children", childId, "registrations"] as const,
  // 047: the child's details, under the child key. Held in memory only (no query persistence).
  childDetails: (childId: string) => ["children", childId, "details"] as const,
  // 009: the registration link page, by its code (a signed-in adult's own children included).
  registrationLink: (code: string) => ["registration-link", code] as const,
  notices: ["notices"] as const,
  notice: (noticeId: string) => ["notices", noticeId] as const,
  // 046: what parents read of public clubs and leagues; all under ["clubs"], so a changed setting drops them together.
  clubs: ["clubs"] as const,
  clubSearch: (query: string) => ["clubs", "search", query] as const,
  publicClub: (orgId: string) => ["clubs", "org", orgId] as const,
  publicLeague: (leagueId: string) => ["clubs", "league", leagueId] as const,
  orgListing: (orgId: string) => ["admin", "orgs", orgId, "listing"] as const,
  leagueListing: (leagueId: string) => ["admin", "leagues", leagueId, "listing"] as const,
  // 002: the caller's orgs, one org and what hangs off it.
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
  // 050: under the season key, so a season's writes and its deletion reach it.
  seasonWaitlist: (orgId: string, seasonId: string) =>
    ["admin", "orgs", orgId, "seasons", seasonId, "waitlist"] as const,
  seasonQuestions: (orgId: string, seasonId: string) =>
    ["admin", "orgs", orgId, "seasons", seasonId, "questions"] as const,
  // 049: a season's waivers and who signed them; a family's signed papers of one sign-up (under the child key).
  seasonWaivers: (orgId: string, seasonId: string) =>
    ["admin", "orgs", orgId, "seasons", seasonId, "waivers"] as const,
  waiverSignatures: (orgId: string, seasonId: string) =>
    ["admin", "orgs", orgId, "seasons", seasonId, "waiver-signatures"] as const,
  registrationWaivers: (orgId: string, seasonId: string, registrationId: string) =>
    [
      "admin",
      "orgs",
      orgId,
      "seasons",
      seasonId,
      "registrations",
      registrationId,
      "waivers",
    ] as const,
  childWaivers: (childId: string, registrationId: string) =>
    ["children", childId, "waivers", registrationId] as const,
  // 010: a division's roster sits under the season key too (a deleted season drops it); the team page, Add players and the
  // division page read their counts from this one entry.
  divisionRoster: (orgId: string, seasonId: string, divisionId: string) =>
    ["admin", "orgs", orgId, "seasons", seasonId, "division", divisionId, "roster"] as const,
  archivedSeasons: (orgId: string) => ["admin", "orgs", orgId, "seasons", "archived"] as const,
  copySources: (orgId: string) => ["admin", "orgs", orgId, "seasons", "copy-sources"] as const,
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
  // 011: schedules. Admin keys sit under the season key (a deleted season drops them); coach keys under the team key; the guardian's under
  // `child` (contracts/api.md "The path of each new key").
  adminTeamSchedule: (orgId: string, seasonId: string, teamId: string, past: boolean) =>
    ["admin", "orgs", orgId, "seasons", seasonId, "team", teamId, "schedule", { past }] as const,
  adminTeamScheduleAll: (orgId: string, seasonId: string, teamId: string) =>
    ["admin", "orgs", orgId, "seasons", seasonId, "team", teamId, "schedule"] as const,
  adminEvent: (orgId: string, seasonId: string, teamId: string, eventId: string) =>
    ["admin", "orgs", orgId, "seasons", seasonId, "team", teamId, "event", eventId] as const,
  adminEventForm: (orgId: string, seasonId: string, teamId: string) =>
    ["admin", "orgs", orgId, "seasons", seasonId, "team", teamId, "event-form"] as const,
  adminSeasonSchedule: (
    orgId: string,
    seasonId: string,
    filters: { divisionId: string | null; teamId: string | null; past: boolean },
  ) => ["admin", "orgs", orgId, "seasons", seasonId, "schedule", filters] as const,
  adminSeasonScheduleAll: (orgId: string, seasonId: string) =>
    ["admin", "orgs", orgId, "seasons", seasonId, "schedule"] as const,
  adminScheduleSummary: (orgId: string, seasonId: string) =>
    ["admin", "orgs", orgId, "seasons", seasonId, "schedule-summary"] as const,
  coachTeamSchedule: (teamId: string, past: boolean) =>
    ["teams", teamId, "schedule", { past }] as const,
  coachTeamScheduleAll: (teamId: string) => ["teams", teamId, "schedule"] as const,
  coachEvent: (teamId: string, eventId: string) => ["teams", teamId, "event", eventId] as const,
  coachEventForm: (teamId: string) => ["teams", teamId, "event-form"] as const,
  // The guardian's keys sit under `child(childId)`, so `handleChildGone` and `LeaveAction` (`removeQueries` on it) drop them too.
  // `isChildScheduleKey` picks them all, whatever the child.
  childSchedules: (childId: string) => ["children", childId, "schedules"] as const,
  childTeamSchedule: (childId: string, teamId: string, past: boolean) =>
    ["children", childId, "schedules", "team", teamId, "schedule", { past }] as const,
  childEvent: (childId: string, teamId: string, eventId: string) =>
    ["children", childId, "schedules", "team", teamId, "event", eventId] as const,
  // 015: the family's events across children and teams (Home, Schedule); infinite pages under one key.
  familyEvents: ["family", "events"] as const,
  needsYou: ["family", "needs-you"] as const,
  // 012: chat. Everything under ["chat"] so one invalidation (a push received in the foreground) refreshes all of it. The report page
  // sits under the org key, like the other admin reads.
  chatAll: ["chat"] as const,
  chatBadge: ["chat", "badge"] as const,
  chatRooms: ["chat", "rooms"] as const,
  chatConsentAsks: (installationId: string) => ["chat", "consent-asks", installationId] as const,
  chatRoom: (teamId: string) => ["chat", "room", teamId] as const,
  chatPostRoom: (postId: string) => ["chat", "post", postId, "room"] as const,
  chatPeople: (teamId: string) => ["chat", "room", teamId, "people"] as const,
  chatReactors: (postId: string) => ["chat", "post", postId, "reactors"] as const,
  chatReport: (orgId: string, reportId: string) =>
    ["admin", "orgs", orgId, "chat-reports", reportId] as const,
  // 013: fees. Under the season key (a deleted season drops them); a payment sits under the payments list key, so one prefix covers both.
  seasonFees: (orgId: string, seasonId: string) =>
    ["admin", "orgs", orgId, "seasons", seasonId, "fees"] as const,
  seasonPayments: (orgId: string, seasonId: string) =>
    ["admin", "orgs", orgId, "seasons", seasonId, "payments"] as const,
  registrationPayment: (orgId: string, seasonId: string, registrationId: string) =>
    ["admin", "orgs", orgId, "seasons", seasonId, "payments", registrationId] as const,
};

/** Any guardian schedule entry of any child (the Next boxes, a team's schedule, an event): for `invalidateQueries({ predicate })`. */
export const isChildScheduleKey = (queryKey: readonly unknown[]): boolean =>
  queryKey[0] === "children" && queryKey[2] === "schedules";
