import { TeamsPage } from "@/features/adminMode/TeamsPage";
import { useStringParam } from "@/features/common/params";

/** The season's teams by division (038): admin mode's Teams tab. */
export default function SeasonTeamsRoute() {
  return <TeamsPage orgId={useStringParam("orgId")} seasonId={useStringParam("seasonId")} />;
}
