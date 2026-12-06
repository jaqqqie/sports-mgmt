import { useStringParam } from "@/features/common/params";
import { EventPage } from "@/features/schedules/EventPage";

/** The coach's event page (011): read-only for a game or an assistant; Edit, Cancel and Delete on a practice the head coach may change. */
export default function CoachEventRoute() {
  return (
    <EventPage
      scope={{ kind: "teams", teamId: useStringParam("teamId") }}
      eventId={useStringParam("eventId")}
    />
  );
}
