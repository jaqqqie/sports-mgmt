import { useStringParam } from "@/features/common/params";
import { TeamForm } from "@/features/teams/TeamForm";

/** Add a team to this division (005, US1). */
export default function NewTeam() {
  return (
    <TeamForm
      orgId={useStringParam("orgId")}
      seasonId={useStringParam("seasonId")}
      divisionId={useStringParam("divisionId")}
    />
  );
}
