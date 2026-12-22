import type {
  Division,
  SeasonDetail,
  SeasonFees,
  SeasonRegistrationsResponse,
  StaffPage,
  Team,
} from "@sm/contracts";
import { compareDivisions, teamsWithout } from "@sm/domain";
import { SORT } from "./wording";

/** Where a row leads: the page that fixes it. */
export type SortTarget =
  | { to: "team"; divisionId: string; teamId: string }
  | { to: "staffByTeam" }
  | { to: "registration"; registrationId: string }
  | { to: "noTeamList" }
  | { to: "division"; divisionId: string }
  | { to: "teams" }
  | { to: "people" }
  | { to: "fees" };

export type SortRow = {
  id: "uncoached" | "children" | "divisions" | "invites" | "stripe";
  title: string;
  detail?: string;
  action: string;
  target: SortTarget;
};

/** The reads "To sort out" is built from; undefined: not here yet, failed, or not allowed. */
export type SortReads = {
  season: SeasonDetail | undefined;
  /** The role a team needs (the first team role: coach). */
  teamRole: { key: string; label: string } | undefined;
  staff: StaffPage | undefined;
  registrations: SeasonRegistrationsResponse | undefined;
  fees: SeasonFees | undefined;
};

/** Children signed up with no team: those who need a division, and those placed in one with no team. */
export function noTeamCount(season: SeasonDetail): number {
  return season.divisions.reduce(
    (n, d) => n + (d.noTeamCount ?? 0),
    season.registration?.needsDivisionCount ?? 0,
  );
}

/** A season that is over (or put away) has nothing left to place or staff. */
const over = (s: SeasonDetail) => s.status === "ended" || s.archived !== null;

const uncoached = (
  season: SeasonDetail,
  roleKey: string | undefined,
): { team: Team; division: Division }[] =>
  roleKey === undefined
    ? []
    : [...season.divisions]
        .sort(compareDivisions)
        .flatMap((division) =>
          teamsWithout({ divisions: [division] }, roleKey).map((team) => ({ team, division })),
        );
const empty = (season: SeasonDetail) =>
  [...season.divisions].sort(compareDivisions).filter((d) => d.teamCount === 0);

/** The counts on the Sign-ups and Teams tabs. */
export function tabCounts(
  season: SeasonDetail | undefined,
  roleKey: string | undefined,
): { signUps: number; teams: number } {
  if (!season || over(season)) return { signUps: 0, teams: 0 };
  return {
    signUps: noTeamCount(season),
    teams: uncoached(season, roleKey).length + empty(season).length,
  };
}

/** The one child with no team, when the list has been read. */
function onlyChild(list: SeasonRegistrationsResponse | undefined) {
  if (!list) return null;
  const waiting = [
    ...list.needsDivision.map((r) => ({ r, division: null as string | null })),
    ...list.divisions.flatMap((d) =>
      d.rows.filter((r) => r.team === null).map((r) => ({ r, division: d.division.name })),
    ),
  ];
  return waiting.length === 1 ? (waiting[0] ?? null) : null;
}

/** "To sort out" (038 A3), most pressing first. A row about one thing names it and opens it; about several, it opens their list. */
export function sortOut({ season, teamRole, staff, registrations, fees }: SortReads): SortRow[] {
  const rows: SortRow[] = [];
  if (season && !over(season)) {
    const gaps = uncoached(season, teamRole?.key);
    const gap = gaps[0];
    if (gap && teamRole)
      rows.push({
        id: "uncoached",
        title: SORT.noCoach(gaps.length, gap.team.name, teamRole.label),
        detail: gaps.length === 1 ? gap.division.name : SORT.names(gaps.map((g) => g.team.name)),
        action: SORT.fix,
        target:
          gaps.length === 1
            ? { to: "team", divisionId: gap.division.id, teamId: gap.team.id }
            : { to: "staffByTeam" },
      });
    const waiting = noTeamCount(season);
    if (waiting > 0) {
      const one = waiting === 1 ? onlyChild(registrations) : null;
      const unplaced = season.registration?.needsDivisionCount ?? 0;
      const detail = one
        ? (one.division ?? SORT.needsDivision)
        : unplaced > 0
          ? SORT.needDivision(unplaced)
          : undefined;
      rows.push({
        id: "children",
        title: SORT.noTeam(
          waiting,
          one ? `${one.r.child.firstName} ${one.r.child.lastName}` : null,
        ),
        ...(detail ? { detail } : {}),
        action: SORT.place,
        target: one ? { to: "registration", registrationId: one.r.id } : { to: "noTeamList" },
      });
    }
    const bare = empty(season);
    const lone = bare[0];
    if (lone)
      rows.push({
        id: "divisions",
        title: SORT.noTeams(bare.length, lone.name),
        ...(bare.length > 1
          ? { detail: SORT.names(bare.map((d) => d.name)) }
          : lone.registeredCount === 0
            ? { detail: SORT.noSignUps }
            : {}),
        action: SORT.open,
        target: bare.length === 1 ? { to: "division", divisionId: lone.id } : { to: "teams" },
      });
  }
  const invites = staff?.invites.filter((i) => i.status === "pending") ?? [];
  if (invites.length > 0)
    rows.push({
      id: "invites",
      title: SORT.invites(invites.length),
      detail: SORT.names(invites.map((i) => i.inviteeName)),
      action: SORT.open,
      target: { to: "people" },
    });
  if (fees?.stripe === "needs_details")
    rows.push({ id: "stripe", title: SORT.stripe, action: SORT.fix, target: { to: "fees" } });
  return rows;
}
