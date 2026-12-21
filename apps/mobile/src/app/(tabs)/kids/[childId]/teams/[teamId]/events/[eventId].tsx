import { useStringParam } from "@/features/common/params";
import { EventSheet } from "@/features/schedules/EventSheet";

/** The guardian's event sheet (011, 030): read-only, over the child page. */
export default function KidsEventRoute() {
  return (
    <EventSheet
      scope={{
        kind: "guardian",
        childId: useStringParam("childId"),
        teamId: useStringParam("teamId"),
      }}
      eventId={useStringParam("eventId")}
    />
  );
}
