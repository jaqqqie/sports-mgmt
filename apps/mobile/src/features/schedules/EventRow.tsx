import type { ScheduleEvent } from "@sm/contracts";
import { changedText, dayLabel, eventLine } from "@sm/domain";
import type { ComponentRef, Ref } from "react";
import { Row, StruckText, Text } from "@/ui";
import { CANCELLED_WORD, cancelledLine, SEASON_PAGE } from "./wording";

/** One line of a row: the text, and whether a cancelled event draws it struck through. */
type Line = { text: string; muted?: boolean; struck?: boolean; testID?: string };

/**
 * The lines of an event row, in the order every list shows them (contracts "Wording"):
 *  - "team" (team schedule, schedule card): day, event line, location, then "Cancelled · <Reason>" and/or "Changed: was …";
 *  - "season" (season schedule): team, event line, "<location> · Home|Away", then "Cancelled · <Reason>" or "Changed".
 */
export function rowLines(
  e: ScheduleEvent,
  mode: "team" | "season",
  teamName?: string,
): { lines: Line[]; label: string } {
  const cancelled = e.cancelled !== null;
  const lines: Line[] = [];
  if (mode === "season") {
    lines.push({ text: teamName ?? "", muted: true });
    lines.push({ text: eventLine(e), struck: cancelled });
    lines.push({ text: SEASON_PAGE.place(e.location, e.homeAway), muted: true });
    if (e.cancelled) lines.push({ text: cancelledLine(e.cancelled), muted: true });
    else if (e.changed) lines.push({ text: SEASON_PAGE.changed, muted: true });
  } else {
    lines.push({ text: dayLabel(e.date), struck: cancelled });
    lines.push({ text: eventLine(e), struck: cancelled });
    lines.push({ text: e.location, muted: true });
    if (e.cancelled) lines.push({ text: cancelledLine(e.cancelled), muted: true });
    const changed = changedText(e);
    if (changed) lines.push({ text: changed, muted: true });
  }
  return { lines, label: lines.map((l) => l.text).join(", ") };
}

/**
 * An event in a list, tappable (the schedule card, the team schedule, the season schedule). A cancelled event's day and line are struck
 * through and the row says "Cancelled · <Reason>" in words, which is also part of what a screen reader reads.
 */
export function EventRow({
  event,
  mode,
  teamName,
  onPress,
  testID,
  ref,
}: {
  event: ScheduleEvent;
  mode: "team" | "season";
  teamName?: string;
  onPress: () => void;
  testID: string;
  ref?: Ref<ComponentRef<typeof Row>>;
}) {
  const { lines, label } = rowLines(event, mode, teamName);
  return (
    <Row
      {...(ref ? { ref } : null)}
      accessibilityLabel={label}
      onPress={onPress}
      testID={testID}
      status={event.cancelled ? { tone: "danger", text: CANCELLED_WORD } : undefined}
    >
      {lines.map((l) =>
        l.struck ? (
          <StruckText key={l.text} importantForAccessibility="no">
            {l.text}
          </StruckText>
        ) : (
          <Text
            key={l.text}
            variant={l.muted ? "caption" : "body"}
            tone={l.muted ? "muted" : "default"}
            importantForAccessibility="no"
          >
            {l.text}
          </Text>
        ),
      )}
    </Row>
  );
}
