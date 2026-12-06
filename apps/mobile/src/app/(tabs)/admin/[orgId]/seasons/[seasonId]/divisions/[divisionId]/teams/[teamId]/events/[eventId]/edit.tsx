import { useStringParam } from "@/features/common/params";
import { AddEventPage } from "@/features/schedules/AddEventPage";

/** Edit event (011): the add form filled from the event, a full-screen form over the event page. */
export default function EditEventRoute() {
  return (
    <AddEventPage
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
