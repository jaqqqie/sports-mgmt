import { useStringParam } from "@/features/common/params";
import { TeamSchedulePage } from "@/features/schedules/TeamSchedulePage";

/** The coach's full team schedule (011), by week. */
export default function CoachScheduleRoute() {
  return <TeamSchedulePage scope={{ kind: "teams", teamId: useStringParam("teamId") }} />;
}
