import { useStringParam } from "@/features/common/params";
import { TeamSchedulePage } from "@/features/schedules/TeamSchedulePage";

/** The child's team schedule (011), opened over the Schedule tab (015, ADR 0021): same page as Family's, its exits name this stack's root. */
export default function ScheduleScheduleRoute() {
  return (
    <TeamSchedulePage
      scope={{
        kind: "guardian",
        childId: useStringParam("childId"),
        teamId: useStringParam("teamId"),
        stack: "schedule",
      }}
    />
  );
}
