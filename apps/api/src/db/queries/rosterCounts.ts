import type { Tx } from "../pool.js";

/** One row of `app.season_roster_counts` (data-model §3.4). */
interface CountRow {
  kind: "team" | "division_no_team" | "needs_division" | "season_no_team" | "season_total";
  division_id: string | null;
  team_id: string | null;
  n: number;
}

export interface RosterCounts {
  /** Players on each team of the season (every team, 0 included). */
  team: ReadonlyMap<string, number>;
  /** Placed in the division with no team (every division, 0 included). */
  divisionNoTeam: ReadonlyMap<string, number>;
  needsDivision: number;
  seasonNoTeam: number;
  seasonTotal: number;
}

/**
 * The only source of roster counts (data-model §3.4): the API maps the function's rows to fields and never counts
 * arrays. The function answers no rows unless the caller holds `registrations.read`, so null means "not allowed to
 * see counts" and the fields stay null.
 */
export async function rosterCounts(
  tx: Tx,
  orgId: string,
  seasonId: string,
): Promise<RosterCounts | null> {
  const rows = await tx<CountRow[]>`
    select kind, division_id, team_id, n::int as n
      from app.season_roster_counts(${orgId}::uuid, ${seasonId}::uuid)`;
  if (rows.length === 0) return null;
  const out = {
    team: new Map<string, number>(),
    divisionNoTeam: new Map<string, number>(),
    needsDivision: 0,
    seasonNoTeam: 0,
    seasonTotal: 0,
  };
  for (const r of rows) {
    if (r.kind === "team" && r.team_id) out.team.set(r.team_id, r.n);
    else if (r.kind === "division_no_team" && r.division_id)
      out.divisionNoTeam.set(r.division_id, r.n);
    else if (r.kind === "needs_division") out.needsDivision = r.n;
    else if (r.kind === "season_no_team") out.seasonNoTeam = r.n;
    else if (r.kind === "season_total") out.seasonTotal = r.n;
  }
  return out;
}
