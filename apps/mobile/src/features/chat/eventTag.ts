import { weekdayName } from "@sm/domain";

/** The tag above the composer when a post is about an event (031 A1): "About Thursday's practice". `today` is for the screens that may say more later. */
export function eventTagLabel(
  event: { kind: "game" | "practice"; date: string; opponent?: string | null },
  _today: string,
): string {
  return `About ${weekdayName(event.date)}'s ${event.kind}`;
}
