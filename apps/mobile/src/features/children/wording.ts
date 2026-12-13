/**
 * The child page's own strings (specs/018-child-page plan "Wording"). Event words are today's (`@sm/domain`, `features/schedules/wording`,
 * Home's `kindWord` and `arriveLine`); sign-up words are 016's `NEEDS` without the children prefix.
 */
import type { ScheduleEvent } from "@sm/contracts";
import {
  dayLabel,
  eventTitle,
  formatDate,
  formatShortDate,
  timeLabel,
  timeRange,
} from "@sm/domain";
import { nextLine } from "@/features/schedules/NextBox";

export const CHILD_PAGE = {
  title: "Child profile",
  edit: "Edit",
  editSpoken: "Edit details",
  add: "+ Add",
  addSpoken: "Add a child",
  nextUp: "Next up",
  nothingScheduled: "Nothing scheduled",
  teamChat: "Team chat",
  schedule: "Schedule",
  more: "More options",
  activity: "Activity",
} as const;

/** "Born April 2, 2016 · Goes by Avie". */
export const bornLine = (dateOfBirth: string, preferredName: string | null): string =>
  preferredName
    ? `Born ${formatDate(dateOfBirth)} · Goes by ${preferredName}`
    : `Born ${formatDate(dateOfBirth)}`;

/** The when line in two parts (023): the kind and day, then the time, which the Next up card draws in `emphasisTime`. */
export const whenParts = (e: ScheduleEvent): { lead: string; time: string } => ({
  lead: `${e.kind === "game" ? "Game" : "Practice"} · ${dayLabel(e.date)} · `,
  time: e.kind === "game" ? timeLabel(e.startTime) : timeRange(e.startTime, e.endTime),
});

/** "Game · Sat, Dec 19 · 9:00 AM" / "Practice · Tue, Sep 7 · 6:00–7:30 PM". */
export const whenLine = (e: ScheduleEvent): string => {
  const { lead, time } = whenParts(e);
  return lead + time;
};

/** The Next up card's team line (023 US2-1): "3rd–4th Navy" for a practice, "3rd–4th Navy vs Helotes Hawks" for a game; the
 * when line already says the kind. `teamLine` stays for the spoken label. */
export const nextTeamLine = (team: string, e: Pick<ScheduleEvent, "kind" | "opponent">): string =>
  e.kind === "game" ? `${team} vs ${e.opponent ?? "TBD"}` : team;

/** "3rd–4th Navy · Game vs Helotes Hawks". */
export const teamLine = (team: string, e: ScheduleEvent): string => `${team} · ${eventTitle(e)}`;

/** "Then: Game vs Helotes Hawks · Sat, Sep 11 · 9:00 AM" (the next open event after a cancelled one). */
export const thenLine = (e: ScheduleEvent): string => `Then: ${nextLine(e)}`;

/** Spoken names of the quick actions: "Team chat, 3rd–4th Navy". */
export const quickSpoken = (action: string, team: string): string => `${action}, ${team}`;

/** "Spring 2028 sign-up closes Jan 15, 2028" / "Spring 2028 sign-up is open". */
export const signUpLine = (season: string, closeDate: string | null): string =>
  closeDate === null
    ? `${season} sign-up is open`
    : `${season} sign-up closes ${formatShortDate(closeDate)}`;
