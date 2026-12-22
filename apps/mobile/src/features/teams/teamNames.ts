import type { SeasonDetail } from "@sm/contracts";
import { validateTeamName } from "@sm/domain";
import { TEAM_ERRORS, teamNameError } from "./wording";

/** Every team of the season, archived ones too (names are unique across the season, FR-002), but not `exceptId`. */
function otherNames(season: SeasonDetail, exceptId?: string): Set<string> {
  const names = new Set<string>();
  for (const d of season.divisions)
    for (const t of d.teams) if (t.id !== exceptId) names.add(t.name.trim().toLowerCase());
  return names;
}

/** The name field's message for `name`, or null when it is fine to send. */
export function nameProblem(name: string, season: SeasonDetail, exceptId?: string): string | null {
  const issue = validateTeamName(name);
  if (issue) return teamNameError(issue);
  const trimmed = name.trim();
  return otherNames(season, exceptId).has(trimmed.toLowerCase())
    ? TEAM_ERRORS.taken(trimmed)
    : null;
}
