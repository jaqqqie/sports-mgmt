import { useStringParam } from "@/features/common/params";
import { ArchivedTeams } from "@/features/teams/ArchivedTeams";

/** This division's archived teams (005, US2). */
export default function ArchivedTeamsRoute() {
  return (
    <ArchivedTeams
      orgId={useStringParam("orgId")}
      seasonId={useStringParam("seasonId")}
      divisionId={useStringParam("divisionId")}
    />
  );
}
