/** "No member organizations" · "1 member organization" · "<n> member organizations". */
const memberCount = (n: number): string =>
  n === 0 ? "No member organizations" : `${n} member ${n === 1 ? "organization" : "organizations"}`;

/** 008b league views (contracts/api.md "Wording (app)"). Labels come from data, never from a key. */
export const LEAGUE = {
  memberCount,
  subtitle: (n: number): string => `League · ${memberCount(n)}`,
  /** The root row's second line: the labels of my league roles, then the count. */
  rowSecondLine: (roleLabels: readonly string[], n: number): string =>
    `${roleLabels.join(", ")} · ${memberCount(n)}`,
  membersTitle: "Member organizations",
  membersEmpty: "No member organizations yet.",
  seeAllMembers: "See all member organizations",
  teamLine:
    "To bring in a club that is already on the app, or take one out, contact the Sports app team.",
  inLeague: (name: string): string => `In ${name}`,
  membersExplain:
    "You see each member's name. Seasons, teams, staff and families stay with each organization.",
  membersContact:
    "To bring in a club that is already on the app, or take one out, contact the Sports app team.",
  adminsTitle: "League admins",
  invitePending: "Invite pending",
  you: "You",
  activityTitle: "League activity",
} as const;
