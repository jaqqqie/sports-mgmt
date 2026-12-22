/** Every string admin mode's own screens say (038). The pages it opens keep their words. */
import type { SeasonStatus } from "@sm/contracts";
import { formatDateRange, statusLabel } from "@sm/domain";

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

export const ADMIN = {
  label: "Admin",
  /** Home's button. */
  enter: "Admin mode",
  leave: "Admin mode. Leave admin mode",
  change: (season: string): string => `Season: ${season}. Change season`,
  chooseTitle: "Change season",
  leagues: "Leagues",
  leaguePage: "League page",
  newSeason: "New season",
  newSeasonFor: (club: string): string => `New season for ${club}`,
  noSeason: "No season yet",
  /** Admin mode opened and no organization came back (043). */
  noClubs: {
    title: "Nothing to manage yet",
    body: "We couldn't find an organization for you to manage. If you were just made an admin, try again in a moment.",
    retry: "Try again",
  },
  tabs: { season: "Season", signUps: "Sign-ups", teams: "Teams", people: "People" },
  /** "Sign-ups, 1 to sort out". */
  tabSpoken: (title: string, n: number): string => (n > 0 ? `${title}, ${n} to sort out` : title),
} as const;

const at = (iso: string): number => Date.parse(`${iso}T00:00:00Z`);
const WEEK = 7 * 86_400_000;

/** "In season · week 5 of 15 · Aug 3 – Nov 14, 2027", or "Upcoming · ...", "Ended Nov 14, 2027 · ...". */
export function seasonLine(s: {
  status: SeasonStatus;
  startDate: string;
  endDate: string;
  today: string;
}): string {
  const range = formatDateRange(s.startDate, s.endDate);
  if (s.status !== "current") return `${statusLabel(s.status, s.endDate)} · ${range}`;
  const week = Math.floor((at(s.today) - at(s.startDate)) / WEEK) + 1;
  const weeks = Math.floor((at(s.endDate) - at(s.startDate)) / WEEK) + 1;
  return `In season · week ${week} of ${weeks} · ${range}`;
}

export const SORT = {
  heading: (n: number): string => (n > 0 ? `To sort out · ${n}` : "To sort out"),
  none: "Nothing to sort out",
  fix: "Fix",
  place: "Place",
  open: "Open",
  noCoach: (n: number, team: string, role: string): string =>
    n === 1 ? `${team} has no ${role.toLowerCase()}` : `${n} teams have no ${role.toLowerCase()}`,
  noTeam: (n: number, child: string | null): string =>
    n === 1 ? `${child ?? "1 child"} has no team` : `${n} children have no team`,
  needsDivision: "Needs a division",
  needDivision: (n: number): string => (n === 1 ? "1 needs a division" : `${n} need a division`),
  noTeams: (n: number, division: string): string =>
    n === 1 ? `${division} has no team` : `${n} divisions have no team`,
  noSignUps: "No sign-ups yet",
  invites: (n: number): string => `${plural(n, "staff invite", "staff invites")} not answered yet`,
  stripe: "Stripe needs more details",
  /** "K–2nd Chargers, 3rd–4th Blue and 2 more". */
  names: (all: readonly string[]): string =>
    all.length <= 2 ? all.join(", ") : `${all.slice(0, 2).join(", ")} and ${all.length - 2} more`,
} as const;

export const FEES = {
  heading: "Season fees",
  connected: "Stripe connected",
  notConnected: "Stripe not connected",
  needsDetails: "Stripe needs more details",
  paid: "Paid",
  unpaid: "Unpaid",
  refunded: "Refunded",
  owed: (money: string): string => `${money} owed`,
  set: "Set the season fee",
} as const;

export const SETUP = {
  heading: "Set-up",
  divisions: "Divisions",
  teams: "Teams",
  signUps: "Sign-ups",
  schedule: "Schedule",
  scheduleDetail: "Practices and games",
  details: "Season details",
} as const;

export const CLUB = {
  admins: "Admins",
  activity: "Activity log",
  seasons: "All seasons",
} as const;

export const NO_SEASON = {
  title: "No season yet",
  body: "A season holds the divisions, teams and sign-ups.",
  readOnly: "An admin of the club sets one up.",
} as const;

export const TEAMS = {
  title: "Teams",
  none: "No teams yet",
  noDivisions: "No divisions yet",
  noDivisionsBody: "Add a division to group teams by age.",
  addDivision: "Add a division",
  /** "No coach yet", "No head coach yet". */
  noCoach: (role: string): string => `No ${role.toLowerCase()} yet`,
  coach: (name: string, head: boolean): string => (head ? `${name} (head)` : name),
  invited: (name: string): string => `${name} (invited)`,
  players: (n: number): string => plural(n, "player", "players"),
} as const;
