import { useStringParam } from "@/features/common/params";
import { EventPage } from "@/features/schedules/EventPage";

/** The guardian's event page (011): read-only. */
export default function KidsEventRoute() {
  return (
    <EventPage
      scope={{
        kind: "guardian",
        childId: useStringParam("childId"),
        teamId: useStringParam("teamId"),
      }}
      eventId={useStringParam("eventId")}
    />
  );
}
