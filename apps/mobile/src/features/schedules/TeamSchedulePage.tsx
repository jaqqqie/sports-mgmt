import type { ScheduleEvent } from "@sm/contracts";
import { weekGroups } from "@sm/domain";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, createRef, type RefObject, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { useFocusWhenReady } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { LoadError } from "@/features/common/errors";
import { useOriginBack } from "@/features/notices/useOriginBack";
import { Button, EmptyState, Heading, makeStyles, Placeholder, Screen, Text } from "@/ui";
import { EventRow } from "./EventRow";
import { lostAccess } from "./lostAccess";
import { where } from "./routes";
import type { Scope } from "./scheduleApi";
import { useListReturn } from "./scheduleNotice";
import { useTeamSchedule } from "./useTeamSchedule";
import { SCHEDULE_EMPTY_BODY, TEAM_PAGE } from "./wording";

const useStyles = makeStyles((t) => ({ week: { gap: t.space.sm } }));

/** The Monday (ISO date) of the week an ISO date falls in: pure calendar arithmetic, no time zone. */
function mondayOf(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const at = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
  at.setUTCDate(at.getUTCDate() - ((at.getUTCDay() + 6) % 7));
  return at.toISOString().slice(0, 10);
}

/**
 * The team's full schedule by week, for the admin, the coach and a guardian (US1-8, US4-6, US5-1, US5-2; FR-007, FR-008, FR-017): the
 * team's name, `<org> · <season>` (a guardian's starts with the child), the weeks from the response's `today` ("This week · Sep 6 – 12"),
 * each event as a row, and "Show past (n)" at the end, which adds the ended events newest first. Opens at this week. A row opens the
 * event page; Back restores the page and focus returns to the row (the heading when it is gone, or after a Delete, announced).
 * A 404 on the next load is lost access: the coach's or the guardian's sentence from the last good load, then the stack's root.
 * Back returns to Activity when opened from a notice.
 */
export function TeamSchedulePage({ scope }: { scope: Scope }) {
  const styles = useStyles();
  const router = useRouter();
  const originBack = useOriginBack(scope.teamId);
  const [past, setPast] = useState(false);
  const query = useTeamSchedule(scope, past);
  const data = query.data;
  const titleRef = useRef<ComponentRef<typeof Heading>>(null);
  const rows = useRef(new Map<string, RefObject<ComponentRef<typeof EventRow> | null>>());
  const remember = useListReturn(titleRef);
  useFocusWhenReady(titleRef, data !== undefined);
  useRefreshOnFocus(query.refetch);

  const names = useRef<{ team?: string; org?: string; child?: string }>({});
  if (data) {
    names.current = {
      team: data.team.name,
      org: data.org.name,
      ...("child" in data ? { child: data.child.firstName } : null),
    };
  }
  const leaving = useRef(false);
  useEffect(() => {
    if (!isApiError(query.error)) return;
    if (query.error.status === 404 && !leaving.current) {
      leaving.current = true;
      lostAccess(scope, names.current, "root");
    } else if (query.error.code === "gone" && !leaving.current) {
      leaving.current = true;
      router.back();
    }
  }, [query.error, scope, router]);

  const rowRef = (id: string) => {
    let r = rows.current.get(id);
    if (!r) {
      r = createRef<ComponentRef<typeof EventRow>>();
      rows.current.set(id, r);
    }
    return r;
  };
  const row = (event: ScheduleEvent) => (
    <EventRow
      key={event.id}
      ref={rowRef(event.id)}
      event={event}
      mode="team"
      testID={`team-schedule-row-${event.id}`}
      onPress={() => {
        remember(rowRef(event.id));
        router.push(where.event(scope, event.id) as never);
      }}
    />
  );

  const weeks = data ? weekGroups(data.upcoming, data.today) : [];
  const shownPast = data?.past ?? [];
  const nothing = data !== undefined && data.upcoming.length === 0 && shownPast.length === 0;
  return (
    <Screen scroll>
      <Stack.Screen options={{ title: data?.team.name ?? "", ...originBack }} />
      {query.isError && !(isApiError(query.error) && [404, 410].includes(query.error.status)) ? (
        <View testID="team-schedule-error">
          <LoadError error={query.error} onRetry={() => void query.refetch()} />
        </View>
      ) : null}
      {data ? (
        <>
          <Heading ref={titleRef} testID="team-schedule-title">
            {data.team.name}
          </Heading>
          <Text tone="muted" testID="team-schedule-header">
            {TEAM_PAGE.header(
              data.org.name,
              data.season.name,
              "child" in data ? data.child.firstName : undefined,
            )}
          </Text>
          {nothing ? (
            <EmptyState
              testID="team-schedule-empty"
              title={TEAM_PAGE.empty}
              body={SCHEDULE_EMPTY_BODY}
            />
          ) : null}
          {weeks.map((w) => (
            <View key={w.heading} style={styles.week}>
              <Heading
                level="heading"
                testID={`team-schedule-week-${mondayOf(w.events[0]?.date ?? data.today)}`}
              >
                {w.heading}
              </Heading>
              {w.events.map(row)}
            </View>
          ))}
          {shownPast.length > 0 ? (
            <View style={styles.week}>
              <Heading level="heading" testID="team-schedule-past-heading">
                {TEAM_PAGE.past}
              </Heading>
              {shownPast.map(row)}
            </View>
          ) : null}
          {!past && data.counts.past > 0 ? (
            <Button
              variant="secondary"
              label={TEAM_PAGE.showPast(data.counts.past)}
              testID="team-schedule-past"
              onPress={() => setPast(true)}
            />
          ) : null}
        </>
      ) : null}
      {query.isPending ? <Placeholder /> : null}
    </Screen>
  );
}
