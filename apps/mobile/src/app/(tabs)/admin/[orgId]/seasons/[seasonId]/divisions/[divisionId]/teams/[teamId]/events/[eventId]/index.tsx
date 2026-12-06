import { useStringParam } from "@/features/common/params";
import { EventPage } from "@/features/schedules/EventPage";

/** The admin's event page (011): the event, its History, Edit event, Cancel event and Delete. */
export default function AdminEventRoute() {
  return (
    <EventPage
      scope={{
        kind: "admin",
        orgId: useStringParam("orgId"),
        seasonId: useStringParam("seasonId"),
        divisionId: useStringParam("divisionId"),
        teamId: useStringParam("teamId"),
      }}
      eventId={useStringParam("eventId")}
    />
  );
}
