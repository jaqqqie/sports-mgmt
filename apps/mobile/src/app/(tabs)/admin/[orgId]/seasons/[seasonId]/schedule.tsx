import { useStringParam } from "@/features/common/params";
import { SeasonSchedulePage } from "@/features/schedules/SeasonSchedulePage";

/** The season's schedule (011): every team's events by day, with division and team filters. */
export default function SeasonScheduleRoute() {
  return (
    <SeasonSchedulePage orgId={useStringParam("orgId")} seasonId={useStringParam("seasonId")} />
  );
}
