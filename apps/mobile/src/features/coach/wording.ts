/**
 * Every string the coach screens say (006 plan "Wording", binding). Single owner; screens import from here. Role and
 * position words come from the caller's `RoleDefinition`s and the API's `label`s, never from a role key (FR-003).
 */

import type { SeasonStatus } from "@sm/contracts";
import { myTeamCaption, withArticle } from "@sm/domain";

export { myTeamCaption };

const lower = (s: string): string => s.toLowerCase();
const capitalize = (s: string): string => (s === "" ? s : s[0]?.toUpperCase() + s.slice(1));

const STATUS: Record<SeasonStatus, string> = {
  current: "In season",
  upcoming: "Upcoming",
  ended: "Ended",
};

/** "In season" / "Upcoming" / "Ended". */
export const seasonStatusText = (status: SeasonStatus): string => STATUS[status];

/** The Teams root. */
export const MY_TEAMS = {
  title: "My teams",
  empty: (org: string): string =>
    `You're not on a team right now. An admin of ${org} can add you to one.`,
  emptyMany: "You're not on a team right now. An admin of your club can add you to one.",
  seasonLine: (name: string, status: SeasonStatus): string => `${name} · ${STATUS[status]}`,
} as const;

/** The coach team page. */
export const COACH_TEAM = {
  you: "(you)",
  /** `plural` is the role's plural label ("Coaches"). */
  coaches: (plural: string): string => capitalize(plural),
  admins: "Admins",
  stepDown: "Step down from this team",
  stepDownTitle: (team: string): string => `Step down from ${team}?`,
  stepDownMessage: (org: string): string =>
    `You stay on staff at ${org}. An admin can add you back.`,
  stepDownConfirm: "Step down",
  steppedDown: (team: string): string => `You stepped down from ${team}.`,
  gone: "You're no longer on this team.",
  goneLast: (roleLabel: string, team: string): string =>
    `You're no longer ${withArticle(lower(roleLabel))} of ${team}.`,
  changed: "Your place on this team changed. Here's what's current.",
} as const;

/** The alerts ask right after Accept (wording version `push.staff_notices.invite.v3`). */
export const INVITE_ALERTS_PROMPT = {
  title: "Want a heads-up when an admin confirms you?",
  body: "We'll tell you on this phone when an admin confirms you, adds you to a team, changes your position or removes you, when your team's schedule changes, and when there's a new message in your team's chat. Alerts never include names or team names. You can turn them off in Account.",
} as const;

/** The alerts ask right after Accept of an org-wide role (wording version `push.staff_notices.invite_org.v1`, 007): no teams. */
export const INVITE_ORG_ALERTS_PROMPT = {
  title: "Want a heads-up when an admin confirms you?",
  body: "We'll tell you on this phone when an admin confirms you or removes you. Alerts never include names. You can turn them off in Account.",
} as const;

/** The alerts ask on the first Teams-tab open (wording version `push.staff_notices.v3`). */
export const TEAMS_PROMPT = {
  title: "Get alerts about your teams?",
  body: "We'll tell you on this phone when an admin adds you to a team, changes your position or removes you, when your team's schedule changes, and when there's a new message in your team's chat. Alerts never include names or team names. You can turn them off in Account.",
  allow: "Turn on alerts",
  notNow: "Not now",
} as const;

/** Shown on the alerts prompt when turning alerts on failed (offline, server error). */
export const ALERTS_PROMPT = {
  failed: "We couldn't turn on alerts. Check your connection and try again.",
} as const;

/** Account. */
export const ACCOUNT = {
  staffNotices: "Team notifications on this phone",
  staffNoticesHint:
    "Alerts when an admin adds you to a team, changes your position or removes you, when your team's schedule changes, and when there's a new message in your team's chat. They never include names.",
} as const;
