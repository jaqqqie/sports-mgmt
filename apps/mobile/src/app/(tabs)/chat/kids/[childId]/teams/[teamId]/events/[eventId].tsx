import { useStringParam } from "@/features/common/params";
import { EventSheet } from "@/features/schedules/EventSheet";

/** The guardian's event sheet opened over a room of the Chat tab from its Next strip (035): Home's sheet, whose exits name this stack's root. */
export default function ChatEventRoute() {
  return (
    <EventSheet
      scope={{
        kind: "guardian",
        childId: useStringParam("childId"),
        teamId: useStringParam("teamId"),
        stack: "chat",
      }}
      eventId={useStringParam("eventId")}
    />
  );
}
