import { useStringParam } from "@/features/common/params";
import { TeamSchedulePage } from "@/features/schedules/TeamSchedulePage";

/** The admin's full team schedule (011), by week. */
export default function AdminTeamScheduleRoute() {
  return (
    <TeamSchedulePage
      scope={{
        kind: "admin",
        orgId: useStringParam("orgId"),
        seasonId: useStringParam("seasonId"),
        divisionId: useStringParam("divisionId"),
        teamId: useStringParam("teamId"),
      }}
    />
  );
}
