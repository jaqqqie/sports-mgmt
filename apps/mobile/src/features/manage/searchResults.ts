import type { MyTeamsResponse, SeasonDetail, SeasonRegistrationsResponse } from "@sm/contracts";
import { SEARCH } from "./wording";

/** Fewer letters than this: no search (one letter matches nearly everyone). */
export const MIN_QUERY = 2;
/** Each group shows at most this many results. */
export const GROUP_CAP = 20;

/** Where a result opens (020 US1 AS-6): a registration page, an admin team page, or the coach team page. */
export type ResultTarget =
  | { kind: "registration"; orgId: string; seasonId: string; registrationId: string }
  | { kind: "adminTeam"; orgId: string; seasonId: string; divisionId: string; teamId: string }
  | { kind: "coachTeam"; teamId: string };

export type SearchResult = { id: string; title: string; subtitle: string; target: ResultTarget };

export type SearchResults = {
  players: SearchResult[];
  families: SearchResult[];
  teams: SearchResult[];
};

/** What search looks through: the seasons and registrations already read for the root, and the adult's own teams. */
export type SearchSource = {
  /** Current and upcoming seasons of the admin's orgs (`SeasonDetail`). */
  seasons: readonly { orgId: string; season: SeasonDetail }[];
  /** Their registrations, where read (`registrations.read`). */
  registrations: readonly { orgId: string; seasonId: string; list: SeasonRegistrationsResponse }[];
  /** My teams (`GET /v1/teams`), or undefined for an adult with none. */
  myTeams: MyTeamsResponse | undefined;
};

/** The query as matched: trimmed, lower case (no `normalize`: it needs Hermes' Intl data, ADR 0013). Null when too short. */
export function searchKey(text: string): string | null {
  const q = text.trim().toLowerCase();
  return q.length >= MIN_QUERY ? q : null;
}

const byTitle = (a: SearchResult, b: SearchResult) => a.title.localeCompare(b.title);
const capped = (list: SearchResult[]) => list.sort(byTitle).slice(0, GROUP_CAP);

/**
 * Results for `query` in three groups (players, families, teams), names matching anywhere, case ignored, at most `GROUP_CAP` each.
 * A team in both the admin's seasons and My teams is listed once, opening the admin team page. Null when the query is too short.
 */
export function search(query: string, source: SearchSource): SearchResults | null {
  const q = searchKey(query);
  if (q === null) return null;
  const hit = (name: string) => name.toLowerCase().includes(q);

  const players: SearchResult[] = [];
  const families: SearchResult[] = [];
  for (const { orgId, seasonId, list } of source.registrations) {
    const rows = [...list.needsDivision, ...list.divisions.flatMap((d) => d.rows)];
    for (const r of rows) {
      const child = `${r.child.firstName} ${r.child.lastName}`;
      const target: ResultTarget = { kind: "registration", orgId, seasonId, registrationId: r.id };
      if (hit(child))
        players.push({
          id: `player-${r.id}`,
          title: child,
          subtitle: SEARCH.playerLine(r.team?.name ?? null, list.season.name),
          target,
        });
      r.guardianNames.forEach((g, n) => {
        if (hit(g))
          families.push({
            id: `family-${r.id}-${n}`,
            title: g,
            subtitle: SEARCH.familyLine(child),
            target,
          });
      });
    }
  }

  const teams: SearchResult[] = [];
  const seen = new Set<string>();
  for (const { orgId, season } of source.seasons) {
    for (const d of season.divisions) {
      for (const t of d.teams) {
        if (t.archived || seen.has(t.id) || !hit(t.name)) continue;
        seen.add(t.id);
        teams.push({
          id: `team-${t.id}`,
          title: t.name,
          subtitle: SEARCH.teamLine(d.name, season.name),
          target: { kind: "adminTeam", orgId, seasonId: season.id, divisionId: d.id, teamId: t.id },
        });
      }
    }
  }
  for (const { seasons } of source.myTeams?.orgs ?? []) {
    for (const { season, teams: rows } of seasons) {
      for (const t of rows) {
        if (seen.has(t.teamId) || !hit(t.teamName)) continue;
        seen.add(t.teamId);
        teams.push({
          id: `team-${t.teamId}`,
          title: t.teamName,
          subtitle: season.name,
          target: { kind: "coachTeam", teamId: t.teamId },
        });
      }
    }
  }
  return { players: capped(players), families: capped(families), teams: capped(teams) };
}
