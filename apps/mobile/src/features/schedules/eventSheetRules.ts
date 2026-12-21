import type { FamilyEvent } from "@/features/home/familyApi";
import type { GuardianStack } from "./scheduleApi";

/** One of the adult's children on the event, as the sheet draws it. `colorSlot` is null until the Kids list has been read. */
export type SheetChild = { id: string; name: string; colorSlot: number | null };

/**
 * The children the sheet shows (030 A3): the adult's children on this event's team, from the family events when the event is in
 * them (Home and Schedule read them), else the child the page was opened for (a link, or an event not in the loaded pages). Each
 * gets its colour from the Kids list when it has been read.
 */
export function sheetChildren(
  familyEvent: Pick<FamilyEvent, "children"> | undefined,
  scopeChild: { id: string; name: string } | undefined,
  slots: ReadonlyMap<string, number>,
): SheetChild[] {
  const list = familyEvent?.children ?? (scopeChild ? [scopeChild] : []);
  return list.map((c) => ({ id: c.id, name: c.name, colorSlot: slots.get(c.id) ?? null }));
}

/** The family event with this id from the loaded pages. */
export function familyEventOf(
  events: readonly FamilyEvent[],
  eventId: string,
): FamilyEvent | undefined {
  return events.find((e) => e.id === eventId);
}

type Current = {
  id: string;
  kind: "game" | "practice";
  date: string;
  startTime: string;
  cancelled: unknown;
};

/** Start order, by the org's wall date and time. */
const startKey = (e: { date: string; startTime: string }): string => `${e.date} ${e.startTime}`;

/**
 * A cancelled event's way forward (030 A5): the team's next event of the same kind that is after this one, not cancelled and not
 * ended, from the loaded family events. `undefined` when this event is not cancelled, or none is loaded.
 */
export function nextAfterCancelled(
  events: readonly FamilyEvent[],
  current: Current,
  teamId: string,
): FamilyEvent | undefined {
  if (!current.cancelled) return undefined;
  return events
    .filter(
      (e) =>
        e.team.id === teamId &&
        e.kind === current.kind &&
        e.id !== current.id &&
        !e.cancelled &&
        !e.ended &&
        startKey(e) > startKey(current),
    )
    .sort((a, b) => (startKey(a) < startKey(b) ? -1 : startKey(a) > startKey(b) ? 1 : 0))[0];
}

/** The reply button shows only when the adult can see the team's room: an active (not archived) room for the team (030 A4). */
export function canReplyInChat(
  rooms: { active: readonly { teamId: string }[] } | undefined,
  teamId: string,
): boolean {
  return rooms?.active.some((r) => r.teamId === teamId) ?? false;
}

const ROOM = {
  kids: "/(tabs)/kids/chat/[teamId]",
  home: "/(tabs)/home/chat/[teamId]",
  schedule: "/(tabs)/schedule/chat/[teamId]",
  chat: "/(tabs)/chat/[teamId]",
} as const;

/** The team's room in the stack the sheet is open in, so Back from the room returns to the sheet. */
export function roomHref(
  stack: GuardianStack | undefined,
  teamId: string,
  event?: { id: string; kind: "game" | "practice"; date: string },
) {
  const params: Record<string, string> = { teamId };
  // 031: the room opens with an "About <event>" tag above the message box
  if (event)
    Object.assign(params, { eventId: event.id, eventKind: event.kind, eventDate: event.date });
  return { pathname: ROOM[stack ?? "kids"], params };
}
