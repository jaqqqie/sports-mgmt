import { useStringParam } from "@/features/common/params";

/** The event a room was opened from (031): `eventId`, `eventKind` and `eventDate` route params, or undefined when it was opened on its own. */
export function useEventParam():
  | { id: string; kind: "game" | "practice"; date: string }
  | undefined {
  const id = useStringParam("eventId");
  const kind = useStringParam("eventKind");
  const date = useStringParam("eventDate");
  if (id === "" || (kind !== "game" && kind !== "practice") || !/^\d{4}-\d{2}-\d{2}$/.test(date))
    return undefined;
  return { id, kind, date };
}
