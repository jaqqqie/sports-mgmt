/** Every string the 046 screens say (finding a club, and "Who can find us"). */
import type { ClubSeason, ClubSummary, RegistrationDivision } from "@sm/contracts";
import { formatMoney, formatShortDate, rangeLabel, SPORT_LABELS, type Sport } from "@sm/domain";

export const FIND = {
  title: "Find a club or league",
  intro: "Search by name to see who is taking sign-ups.",
  field: "Club or league name",
  none: "No matches.",
  more: "There are more matches. Type more of the name.",
  notHereTitle: "Not here?",
  notHere:
    "Some clubs are private. Ask yours for its sign-up link; opening it brings you straight to the right page.",
  noSignUps: "No sign-ups open",
  open: (n: number): string => `Open for sign-up · ${n} ${n === 1 ? "season" : "seasons"}`,
} as const;

export const PAGE = {
  openHeading: "Open for sign-up",
  noSeasons: "No sign-ups open right now.",
  noClubs: "This league has no clubs in search yet.",
  clubsHeading: "Clubs",
  signUp: "Sign up",
  signUpSpoken: (season: string): string => `Sign up for ${season}`,
  clubGone: "That club can't be found.",
  leagueGone: "That league can't be found.",
  backToSearch: "Back to search",
} as const;

/** "Tackle football, cheer". */
export const sportsLine = (sports: readonly Sport[]): string =>
  sports.map((s, i) => (i === 0 ? SPORT_LABELS[s] : SPORT_LABELS[s].toLowerCase())).join(", ");

export const townLine = (city: string, state: string): string =>
  [city.trim(), state.trim()].filter(Boolean).join(", ");

/** "Boerne, TX · Tackle football, cheer". */
export const placeLine = (c: Pick<ClubSummary, "city" | "state" | "sports">): string =>
  [townLine(c.city, c.state), sportsLine(c.sports)].filter(Boolean).join(" · ");

/** What the season's divisions cover: "Grades K–6", "Ages 7–10", or both. "" with no divisions. */
export function coveredLine(divisions: readonly RegistrationDivision[]): string {
  return (["grade", "age"] as const)
    .flatMap((basis) => {
      const of = divisions.filter((d) => d.basis === basis);
      if (of.length === 0) return [];
      const from = Math.min(...of.map((d) => d.rangeFrom));
      const to = Math.max(...of.map((d) => d.rangeTo));
      return [rangeLabel(basis, from, to)];
    })
    .join(" · ");
}

/** "$150 · closes Jul 15, 2027"; either part alone; "" with neither. */
export function feeLine({ feeCents, closeDate }: Pick<ClubSeason, "feeCents" | "closeDate">) {
  const fee = feeCents === null ? "" : formatMoney(feeCents);
  if (closeDate === null) return fee;
  const closes = `closes ${formatShortDate(closeDate)}`;
  return fee ? `${fee} · ${closes}` : `Closes ${formatShortDate(closeDate)}`;
}

export const LISTING = {
  title: "Who can find us",
  private: "Private",
  inSearch: "Public · in search",
  public: "Public",
  city: "City",
  state: "State",
  stateHint: "Two letters, like TX.",
  preview: "What parents see in search",
  previewNoTown: "Add your city and state",
  publicClubs: (n: number): string => `${n} public ${n === 1 ? "club" : "clubs"}`,
  never: "Children, families, teams and schedules are never shown in search.",
  save: "Save",
  cityRequired: "Enter the city.",
  cityInvalid: "Enter the city's name, on one line.",
  cityTooLong: "Use 60 characters or fewer.",
  stateRequired: "Enter the state.",
  stateInvalid: "Use a two-letter US state code, like TX.",
  org: {
    for: (name: string): string => `For ${name}, all seasons.`,
    privateCaption: "Only people with your sign-up link can get in. New clubs start here.",
    publicCaption: "Any parent can find you by name in the app.",
    note: null,
    footer:
      "Your sign-up links work either way. Any club admin can change this, and the change is recorded.",
  },
  league: {
    for: (name: string): string => `For ${name}.`,
    privateCaption: "Parents can't find the league in search. New leagues start here.",
    publicCaption: "Any parent can find you by name in the app.",
    note: "Each club chooses for itself: making the league public doesn't make its clubs public.",
    footer:
      "Your clubs' sign-up links work either way. Any league admin can change this, and the change is recorded.",
  },
} as const;
