import type { ScheduleEvent } from "@sm/contracts";
import { dayLabel, eventTitle, timeLabel, timeRange } from "@sm/domain";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { type ComponentRef, type RefObject, useRef } from "react";
import { View } from "react-native";
import { useReturnFocus } from "@/a11y/focus";
import { queryKeys } from "@/api/keys";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { retryTransient } from "@/features/common/errors";
import { Button, EmptyState, Heading, makeStyles, StatusLabel, StruckText, Text } from "@/ui";
import { where } from "./routes";
import { type ChildSchedulesResponse, scheduleApi } from "./scheduleApi";
import { CANCELLED_WORD, cancelledLine, NEXT_BOX, SCHEDULE_EMPTY_BODY } from "./wording";

const useStyles = makeStyles((t) => ({ box: { gap: t.space.xs } }));

type Item = ChildSchedulesResponse["items"][number];

/** The child's Next boxes (`GET /v1/children/{id}/schedules`): one per registration with a team. A 404 leaves the Seasons card as it was. */
export function useChildSchedules(childId: string) {
  const query = useQuery({
    queryKey: queryKeys.childSchedules(childId),
    queryFn: () => scheduleApi.childSchedules(childId),
    enabled: childId !== "",
    retry: retryTransient,
  });
  useRefreshOnFocus(query.refetch);
  return query.data;
}

/** "Practice · Tue, Sep 7 · 6:00–7:30 PM" / "Game vs Helotes Hawks · Sat, Sep 11 · 9:00 AM": the event line with its day. */
export function nextLine(e: ScheduleEvent): string {
  const when = e.kind === "game" ? timeLabel(e.startTime) : timeRange(e.startTime, e.endTime);
  return `${eventTitle(e)} · ${dayLabel(e.date)} · ${when}`;
}

function EventText({ event, testID }: { event: ScheduleEvent; testID: string }) {
  const struck = event.cancelled !== null;
  return (
    <View testID={testID} accessible accessibilityLabel={nextLabel(event)}>
      {struck ? (
        <StruckText importantForAccessibility="no">{nextLine(event)}</StruckText>
      ) : (
        <Text importantForAccessibility="no">{nextLine(event)}</Text>
      )}
      <Text tone="muted" variant="caption" importantForAccessibility="no">
        {event.location}
      </Text>
      {event.cancelled ? (
        <>
          <Text tone="muted" variant="caption" importantForAccessibility="no">
            {cancelledLine(event.cancelled)}
          </Text>
          <View accessible={false} importantForAccessibility="no">
            <StatusLabel tone="danger" text={CANCELLED_WORD} />
          </View>
        </>
      ) : null}
    </View>
  );
}

const nextLabel = (e: ScheduleEvent): string =>
  [nextLine(e), e.location, e.cancelled ? cancelledLine(e.cancelled) : null]
    .filter(Boolean)
    .join(", ");

/**
 * The Next box under a Seasons row's team and coach lines (US5-1..3; FR-007): "Next", the next event that hasn't ended with its day
 * and place, struck through with "Cancelled · <Reason>" when it is cancelled (then the next open one), and See schedule (only when
 * something is to come or has passed), or "Nothing on the schedule yet.". All of it as the server sent it: nothing is computed here.
 */
export function NextBox({ childId, item }: { childId: string; item: Item }) {
  const styles = useStyles();
  const router = useRouter();
  const noFallback = useRef<unknown>(null);
  const remember = useReturnFocus(noFallback as RefObject<unknown>);
  const open = useRef<ComponentRef<typeof Button>>(null);
  return (
    <View style={styles.box} testID={`next-box-${item.registrationId}`}>
      <Heading level="heading" testID="next-heading">
        {NEXT_BOX.heading}
      </Heading>
      {item.next ? <EventText event={item.next} testID="next-event" /> : null}
      {item.next?.cancelled && item.nextOpen ? (
        <EventText event={item.nextOpen} testID="next-open" />
      ) : null}
      {item.next === null ? (
        <EmptyState testID="next-empty" title={NEXT_BOX.empty} body={SCHEDULE_EMPTY_BODY} />
      ) : null}
      {item.next !== null || item.hasPast ? (
        <Button
          ref={open}
          variant="secondary"
          label={NEXT_BOX.seeSchedule}
          testID="next-see-schedule"
          onPress={() => {
            remember(open);
            router.push(
              where.schedule({ kind: "guardian", childId, teamId: item.team.id }) as never,
            );
          }}
        />
      ) : null}
    </View>
  );
}
