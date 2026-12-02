import { useStringParam } from "@/features/common/params";
import { SeasonPage } from "@/features/seasons/SeasonPage";

/** Season page: divisions, Add a division (004, US1). */
export default function SeasonRoute() {
  return <SeasonPage orgId={useStringParam("orgId")} seasonId={useStringParam("seasonId")} />;
}
