import { useStringParam } from "@/features/common/params";
import { TeamPage } from "@/features/staff/TeamPage";

/** The admin team page (006, K1): the team's coaches, Add a coach, Edit team. Edit team is `./edit`. */
export default function TeamPageRoute() {
  return (
    <TeamPage
      orgId={useStringParam("orgId")}
      seasonId={useStringParam("seasonId")}
      divisionId={useStringParam("divisionId")}
      teamId={useStringParam("teamId")}
    />
  );
}
