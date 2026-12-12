import { dayLabel } from "@sm/domain";
import type { ComponentRef, Ref } from "react";
import { CANCELLED_WORD, cancelledLine } from "@/features/schedules/wording";
import { Row, StruckText, Text } from "@/ui";
import type { FamilyEvent } from "./familyApi";
import { changedLine, childNames, HOME, rowTitle } from "./wording";

type Line = { key: string; text: string; muted?: boolean; struck?: boolean };

/** The lines of an event row, in order (contracts "Wording"): day (Next up only), "<team> · <event line>", "<children> · <place>", then the words. */
function linesOf(e: FamilyEvent, showDay: boolean): Line[] {
  const cancelled = e.cancelled !== null;
  const lines: Line[] = [];
  if (showDay) lines.push({ key: "day", text: dayLabel(e.date), muted: true, struck: cancelled });
  lines.push({ key: "title", text: rowTitle(e), struck: cancelled });
  lines.push({ key: "who", text: `${childNames(e)} · ${e.location}`, muted: true });
  if (e.cancelled) lines.push({ key: "cancelled", text: cancelledLine(e.cancelled), muted: true });
  const changed = changedLine(e);
  if (changed) lines.push({ key: "changed", text: changed, muted: true });
  return lines;
}

/**
 * One family event as a row (Next up on Home, the Schedule list): today's words with the team in front, the children of the adult on
 * the team, and a "Cancelled" (danger) or "Changed" (warning) label. A cancelled event's lines are struck through and say
 * "Cancelled · <Reason>" in words, which is also what a screen reader reads.
 */
export function FamilyEventRow({
  event,
  showDay,
  onPress,
  testID,
  ref,
}: {
  event: FamilyEvent;
  showDay: boolean;
  onPress: () => void;
  testID: string;
  ref?: Ref<ComponentRef<typeof Row>>;
}) {
  const lines = linesOf(event, showDay);
  const status = event.cancelled
    ? ({ tone: "danger", text: CANCELLED_WORD } as const)
    : event.changed
      ? ({ tone: "warning", text: HOME.changed } as const)
      : undefined;
  return (
    <Row
      {...(ref ? { ref } : null)}
      accessibilityLabel={lines.map((l) => l.text).join(", ")}
      onPress={onPress}
      testID={testID}
      status={status}
    >
      {lines.map((l) =>
        l.struck ? (
          <StruckText key={l.key} importantForAccessibility="no">
            {l.text}
          </StruckText>
        ) : (
          <Text
            key={l.key}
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
