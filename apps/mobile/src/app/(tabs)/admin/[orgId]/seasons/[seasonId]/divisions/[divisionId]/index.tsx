import { useStringParam } from "@/features/common/params";
import { DivisionPage } from "@/features/teams/DivisionPage";

/** The division page: limits, season, Teams card (005, US1/US3). */
export default function DivisionRoute() {
  return (
    <DivisionPage
      orgId={useStringParam("orgId")}
      seasonId={useStringParam("seasonId")}
      divisionId={useStringParam("divisionId")}
    />
  );
}
