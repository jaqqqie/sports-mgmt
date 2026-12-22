import type { ChatPostEvent } from "@sm/contracts";
import { dayLabel, reasonLabel, timeLabel, weekdayName } from "@sm/domain";
import type { TaggedEvent } from "./roomBelow";
import { EVENT_CARD } from "./wording";

/** What a card draws: a post's event, or only the tag of a post still being sent (its time and place come with the answer). */
export type CardEvent = ChatPostEvent | TaggedEvent;
export const isFull = (e: CardEvent): e is ChatPostEvent => "startTime" in e;

export type CardLine = { state: "cancelled" | "ended" | "changed" | "place"; text: string };

/** The card's second line (036 A1), the first that applies. "Since": only when it was cancelled after the message was written. */
export function cardLine(e: ChatPostEvent): CardLine {
  if (e.cancel) {
    const word = e.cancel.afterPost ? EVENT_CARD.sinceCancelled : EVENT_CARD.cancelled;
    return {
      state: "cancelled",
      text: `${word} · ${reasonLabel(e.cancel.reason, e.cancel.reasonText)}`,
    };
  }
  if (e.ended) return { state: "ended", text: `${EVENT_CARD.ended} · ${e.location}` };
  if (e.changed) return { state: "changed", text: `${EVENT_CARD.changed} · ${e.location}` };
  return { state: "place", text: e.location };
}

export const cardTitle = (e: CardEvent): string =>
  isFull(e) ? `${EVENT_CARD.kind[e.kind]} · ${timeLabel(e.startTime)}` : EVENT_CARD.kind[e.kind];

/** The date tile: "Thu" and "9". */
export const cardDay = (date: string): { weekday: string; day: string } => ({
  weekday: weekdayName(date).slice(0, 3),
  day: String(Number(date.slice(8))),
});

/** The one line at large text (036 A6): "Thu 9 · 6:00 PM", or "Thu 9 · Cancelled". */
export function cardCompact(e: CardEvent): string {
  const { weekday, day } = cardDay(e.date);
  const what = !isFull(e)
    ? EVENT_CARD.kind[e.kind]
    : e.cancel
      ? EVENT_CARD.cancelled
      : timeLabel(e.startTime);
  return `${weekday} ${day} · ${what}`;
}

/** All of it, for a screen reader: "Practice, Thu, Sep 9, 6:00 PM, Field 3, Since cancelled · Lightning". */
export function cardSpoken(e: CardEvent): string {
  const head = `${EVENT_CARD.kind[e.kind]}, ${dayLabel(e.date)}`;
  if (!isFull(e)) return head;
  const line = cardLine(e);
  const status =
    line.state === "cancelled"
      ? [line.text]
      : line.state === "place"
        ? []
        : [EVENT_CARD[line.state]];
  return [head, timeLabel(e.startTime), e.location, ...status].join(", ");
}
