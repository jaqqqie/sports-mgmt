import { router } from "expo-router";
import { useRef, useState } from "react";
import { announce } from "@/a11y/announce";
import { useStringParam } from "@/features/common/params";
import { useSeason } from "@/features/seasons/useSeasonQueries";
import { TeamForm } from "@/features/teams/TeamForm";
import { TeamView } from "@/features/teams/TeamView";
import { findTeam } from "@/features/teams/teamLookup";
import { TEAM_GONE } from "@/features/teams/wording";

/**
 * Edit team (005, US2, moved under the team page in 006): the edit form for an active team in an open season, the read-only view otherwise (an
 * archived team, or any team of an archived season). Which one is decided once, when the season first loads, so a
 * background refetch never swaps the form for the view under the admin's typing. A team that is not in the season
 * (removed, or another org's) is "This team was removed.", and `dismissTo` the division page, because the team page
 * under this screen is gone too (the season page when the division is gone as well).
 */
export default function TeamRoute() {
  const orgId = useStringParam("orgId");
  const seasonId = useStringParam("seasonId");
  const divisionId = useStringParam("divisionId");
  const teamId = useStringParam("teamId");
  const season = useSeason(orgId, seasonId);
  const [mode, setMode] = useState<"form" | "view" | null>(null);
  const announced = useRef(false);
  const s = season.data;
  if (s && mode === null) {
    const team = findTeam(s, teamId);
    if (team) setMode(team.can.edit ? "form" : "view");
    else if (!announced.current) {
      announced.current = true;
      announce(TEAM_GONE);
      queueMicrotask(() => {
        if (s.divisions.some((d) => d.id === divisionId)) {
          router.dismissTo({
            pathname: "/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]",
            params: { orgId, seasonId, divisionId },
          });
        } else {
          router.dismissTo({
            pathname: "/(tabs)/admin/[orgId]/seasons/[seasonId]",
            params: { orgId, seasonId },
          });
        }
      });
    }
  }
  if (mode === "form") {
    return <TeamForm orgId={orgId} seasonId={seasonId} divisionId={divisionId} teamId={teamId} />;
  }
  return mode === "view" ? (
    <TeamView orgId={orgId} seasonId={seasonId} divisionId={divisionId} teamId={teamId} />
  ) : null;
}
