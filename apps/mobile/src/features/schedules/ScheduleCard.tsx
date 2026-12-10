import { useRouter } from "expo-router";
import { type ComponentRef, createRef, type RefObject, useRef } from "react";
import { isApiError } from "@/api/client";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { LoadError } from "@/features/common/errors";
import { Button, Card, EmptyState, Heading, Placeholder, Text } from "@/ui";
import { EventRow } from "./EventRow";
import { where } from "./routes";
import type { Scope } from "./scheduleApi";
import { useDeletedNotice } from "./scheduleNotice";
import { useTeamSchedule } from "./useTeamSchedule";
import { CARD, SCHEDULE_EMPTY_BODY, scheduleCounts } from "./wording";

const SHOWN = 3;

/**
 * The Schedule card on the admin team page and the coach team page, above the Roster card (US1-1, US4-1; FR-007, FR-008, FR-017):
 * `Schedule`, the counts exactly as the server sent them, the next three events, Add event (admin) / Add practice (head coach), See full
 * schedule, or "Nothing on the schedule yet". Read-only (no add) when the team or season is archived, or the caller can't manage
 * (the response's `can`). Gone from the page when the schedule read answers 404: the caller can't read schedules here.
 * Focus: the page remembers the heading before a push (Add) or the row (an event, falling back to the heading); after a Delete the
 * heading is announced "Deleted." and focused (`useDeletedNotice`).
 */
export function ScheduleCard({
  scope,
  remember,
  headingRef: given,
}: {
  scope: Scope;
  /** The page's `useReturnFocus` remember function. */
  remember: (opener: RefObject<unknown>) => void;
  /** The heading, when the page needs it too; else the card makes its own. */
  headingRef?: RefObject<ComponentRef<typeof Heading> | null>;
}) {
  const router = useRouter();
  const own = useRef<ComponentRef<typeof Heading>>(null);
  const headingRef = given ?? own;
  const rows = useRef(new Map<string, RefObject<ComponentRef<typeof EventRow> | null>>());
  const seeAll = useRef<ComponentRef<typeof Button>>(null);
  const query = useTeamSchedule(scope, false);
  useRefreshOnFocus(query.refetch);
  useDeletedNotice(headingRef, remember);

  if (query.isError) {
    if (isApiError(query.error) && query.error.status === 404) return null;
    if (!query.data) return <LoadError error={query.error} onRetry={() => void query.refetch()} />;
  }
  const data = query.data;
  if (!data) {
    // Before the first answer: the card's shell with a placeholder in it. A 404 or an error was handled above.
    if (!query.isPending) return null;
    return (
      <Card testID="schedule-card">
        <Heading ref={headingRef} level="heading" testID="schedule-heading">
          {CARD.heading}
        </Heading>
        <Placeholder kind="card" />
      </Card>
    );
  }

  const rowRef = (id: string) => {
    let r = rows.current.get(id);
    if (!r) {
      r = createRef<ComponentRef<typeof EventRow>>();
      rows.current.set(id, r);
    }
    return r;
  };
  /** The row, or the heading once the row is gone (a deleted or moved event). */
  const rowOrHeading = (id: string): RefObject<unknown> => ({
    get current() {
      return rows.current.get(id)?.current ?? headingRef.current;
    },
  });

  const coach = scope.kind === "teams";
  const canAdd = coach ? data.can.addPractice : data.can.addGame || data.can.addPractice;
  const empty = data.counts.toCome + data.counts.cancelledToCome === 0;
  return (
    <Card testID="schedule-card">
      <Heading ref={headingRef} level="heading" testID="schedule-heading">
        {CARD.heading}
      </Heading>
      {empty ? (
        <EmptyState testID="schedule-empty" title={CARD.empty} body={SCHEDULE_EMPTY_BODY} />
      ) : (
        <Text tone="muted" testID="schedule-counts">
          {scheduleCounts(data.counts.toCome, data.counts.gamesToCome)}
        </Text>
      )}
      {data.upcoming.slice(0, SHOWN).map((e) => (
        <EventRow
          key={e.id}
          ref={rowRef(e.id)}
          event={e}
          mode="team"
          testID={`schedule-row-${e.id}`}
          onPress={() => {
            remember(rowOrHeading(e.id));
            router.push(where.event(scope, e.id) as never);
          }}
        />
      ))}
      {coach ? (
        <Text tone="muted" testID="schedule-coach-line">
          {data.can.addPractice ? CARD.gamesSetBy(data.org.name) : CARD.setsSchedule(data.org.name)}
        </Text>
      ) : null}
      {canAdd ? (
        <Button
          label={coach ? CARD.addPractice : CARD.addEvent}
          testID={coach ? "schedule-add-practice" : "schedule-add-event"}
          onPress={() => {
            remember(headingRef);
            router.push(where.add(scope) as never);
          }}
        />
      ) : null}
      <Button
        ref={seeAll}
        variant="secondary"
        label={CARD.seeAll}
        testID="schedule-see-all"
        onPress={() => {
          remember(seeAll);
          router.push(where.schedule(scope) as never);
        }}
      />
    </Card>
  );
}
