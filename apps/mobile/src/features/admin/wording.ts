import { Platform } from "react-native";

/** "Face ID" on iPhone, "fingerprint" on Android (spec US1: "Face ID or fingerprint"). */
export const biometricName = (): string => (Platform.OS === "ios" ? "Face ID" : "fingerprint");

export const WRONG_CODE = "That didn't work. Try again.";
export const LOCKED_MESSAGE = "Too many tries. Wait a few minutes.";

/** "Try again after 3:15 PM." for a lock end time, or "" when it isn't known. */
export function retryAfter(lockedUntil: string | null): string {
  if (!lockedUntil) return "";
  const at = new Date(lockedUntil);
  if (Number.isNaN(at.getTime())) return "";
  return `Try again after ${at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.`;
}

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
  teamLine: "Organizations join or leave through the Sports app team.",
  inLeague: (name: string): string => `In ${name}`,
  membersExplain:
    "You see each member's name. Seasons, teams, staff and families stay with each organization.",
  membersContact: "To add or remove a member, contact the Sports app team.",
  adminsTitle: "League admins",
  invitePending: "Invite pending",
  you: "You",
  activityTitle: "League activity",
} as const;
