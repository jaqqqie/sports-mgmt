import { useStringParam } from "@/features/common/params";
import { TeamSchedulePage } from "@/features/schedules/TeamSchedulePage";

/** The child's team schedule (011), by week, read-only. */
export default function KidsScheduleRoute() {
  return (
    <TeamSchedulePage
      scope={{
        kind: "guardian",
        childId: useStringParam("childId"),
        teamId: useStringParam("teamId"),
      }}
    />
  );
}
