import { useStringParam } from "@/features/common/params";
import { EventSheet } from "@/features/schedules/EventSheet";

/** The guardian's event sheet (011, 030), opened over the Schedule tab (015, ADR 0021): the same sheet as Family's, its exits name this stack's root. */
export default function ScheduleEventRoute() {
  return (
    <EventSheet
      scope={{
        kind: "guardian",
        childId: useStringParam("childId"),
        teamId: useStringParam("teamId"),
        stack: "schedule",
      }}
      eventId={useStringParam("eventId")}
    />
  );
}
