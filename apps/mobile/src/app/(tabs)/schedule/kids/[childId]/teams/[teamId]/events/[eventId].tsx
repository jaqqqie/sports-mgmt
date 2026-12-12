import { useStringParam } from "@/features/common/params";
import { EventPage } from "@/features/schedules/EventPage";

/** The guardian's event page (011), opened over the Schedule tab (015, ADR 0021): same page as Family's, its exits name this stack's root. */
export default function ScheduleEventRoute() {
  return (
    <EventPage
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
