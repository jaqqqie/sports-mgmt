import { useStringParam } from "@/features/common/params";
import { EditSeason } from "@/features/seasons/EditSeason";

/** Edit season (004, US3). */
export default function EditSeasonRoute() {
  return <EditSeason orgId={useStringParam("orgId")} seasonId={useStringParam("seasonId")} />;
}
