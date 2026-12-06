import { useStringParam } from "@/features/common/params";
import { AddEventPage } from "@/features/schedules/AddEventPage";

/** Edit event for the head coach (011): the add form filled from the practice, a full-screen form over the event page. */
export default function CoachEditEventRoute() {
  return (
    <AddEventPage
      scope={{ kind: "teams", teamId: useStringParam("teamId") }}
      eventId={useStringParam("eventId")}
    />
  );
}
