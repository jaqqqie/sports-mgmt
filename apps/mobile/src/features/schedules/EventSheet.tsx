import { changedText, dayLabelLong, eventTitle, timeLabel, timeRange } from "@sm/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { type ComponentRef, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { View } from "react-native";
import { useFocusWhenReady } from "@/a11y/focus";
import { api, isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { overRoomHref, replyInRoomBelow, useOverRoom } from "@/features/chat/roomBelow";
import { useChatRooms } from "@/features/chat/useChatRooms";
import { isNotFound, LoadError, retryTransient } from "@/features/common/errors";
import { nextUpDay } from "@/features/home/homeEvents";
import { useFamilyEvents } from "@/features/home/useFamilyEvents";
import { markOpenedFrom, peekOrigin } from "@/features/notices/origin";
import { useOriginBack } from "@/features/notices/useOriginBack";
import {
  Button,
  ChildMark,
  Heading,
  makeStyles,
  Placeholder,
  RouteSheet,
  Row,
  StatusLabel,
  StruckText,
  Text,
} from "@/ui";
import { EventChatSection } from "./EventChatSection";
import {
  canReplyInChat,
  familyEventOf,
  nextAfterCancelled,
  roomHref,
  sheetChildren,
} from "./eventSheetRules";
import { eventRemoved, lostAccess } from "./lostAccess";
import { where } from "./routes";
import { type Scope, scheduleApi } from "./scheduleApi";
import { cachedChildName, eventKey } from "./useTeamSchedule";
import { cancelledLine, EVENT, EVENT_SHEET } from "./wording";

type GuardianScope = Extract<Scope, { kind: "guardian" }>;

const useStyles = makeStyles((t) => ({
  block: { gap: t.space.sm },
  children: { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: t.space.sm },
  chip: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: t.space.sm,
    minHeight: t.size.minTapTarget,
    paddingLeft: t.space.xs,
    paddingRight: t.space.md,
    borderRadius: t.radius.full,
    backgroundColor: t.color.background,
  },
}));

/**
 * A parent's event as a sheet over the screen it was opened from (030, design G-2): status ("Cancelled · Lightning", "Changed"),
 * title, `<team> · <season>`, day, time, place, Arrive by, Home or Away, notes, the adult's children on the team, "Reply in the team
 * chat" (only when the adult can see the room; it opens in the same tab and Back returns here) and, on a cancelled event, the team's
 * next one of the same kind. The route is a transparent modal, so closing is `router.back()` and nothing under it moves.
 * What `EventPage` did for a guardian stays: the title takes focus when the event is there; a 404 is lost access (announced, then
 * the stack's root); a 410 is "removed from the schedule"; a failed load shows Try again. Opened from a notice, closing goes to
 * Activity (`useOriginBack`).
 */
export function EventSheet({ scope, eventId }: { scope: GuardianScope; eventId: string }) {
  const styles = useStyles();
  const router = useRouter();
  const queryClient = useQueryClient();
  // Read before `useOriginBack` takes it: a swap to the next event opens a new sheet, which must find it again.
  const [origin] = useState(() => peekOrigin(scope.teamId));
  useOriginBack(scope.teamId);
  const query = useQuery({
    queryKey: eventKey(scope, eventId),
    queryFn: () => scheduleApi.event(scope, eventId),
    retry: retryTransient,
  });
  useRefreshOnFocus(query.refetch);
  const data = query.data;
  const e = data?.event;

  const titleRef = useRef<ComponentRef<typeof Heading>>(null);
  useFocusWhenReady(titleRef, e !== undefined);

  const kids = useQuery({ queryKey: queryKeys.children, queryFn: api.listChildren });
  const { events } = useFamilyEvents();
  const rooms = useChatRooms();

  const leaving = useRef(false);
  const names = { team: data?.team.name, org: data?.org.name };
  const lostRef = useRef(names);
  lostRef.current = {
    ...lostRef.current,
    ...Object.fromEntries(Object.entries(names).filter(([, v]) => v !== undefined)),
  };
  const overRoom = useOverRoom();
  const goneNow = useCallback(() => {
    if (leaving.current) return;
    leaving.current = true;
    lostAccess(scope, { ...lostRef.current, child: cachedChildName(queryClient, scope) }, "root");
  }, [scope, queryClient]);
  useEffect(() => {
    if (isNotFound(query.error)) goneNow();
  }, [query.error, goneNow]);
  useEffect(() => {
    if (isApiError(query.error, "gone") && !leaving.current) {
      leaving.current = true;
      eventRemoved(scope, overRoom);
    }
  }, [query.error, scope, overRoom]);

  const slots = useMemo(
    () => new Map((kids.data?.children ?? []).map((k) => [k.id, k.colorSlot])),
    [kids.data],
  );
  const scopeKid = kids.data?.children.find((k) => k.id === scope.childId);
  const scopeChild = scopeKid
    ? { id: scopeKid.id, name: scopeKid.preferredName ?? scopeKid.firstName }
    : undefined;
  const shown = sheetChildren(familyEventOf(events, eventId), scopeChild, slots);
  const next = e ? nextAfterCancelled(events, e, scope.teamId) : undefined;
  // Opened from the room's Next strip (035): the room is right under this sheet, so replying goes back to it.
  const reply = canReplyInChat(rooms.data, scope.teamId);
  const when = e ? `${dayLabelLong(e.date)} · ${timeRange(e.startTime, e.endTime)}` : "";

  return (
    <RouteSheet testID="event-sheet">
      {query.isError && !isNotFound(query.error) && !isApiError(query.error, "gone") ? (
        <LoadError error={query.error} onRetry={() => void query.refetch()} />
      ) : null}
      {query.isPending ? <Placeholder /> : null}
      {data && e ? (
        <>
          <View style={styles.block}>
            {e.cancelled ? (
              <StatusLabel
                tone="danger"
                icon="cancelled"
                testID="event-cancelled"
                text={cancelledLine(e.cancelled)}
              />
            ) : null}
            {changedText(e) ? (
              <StatusLabel
                tone="warning"
                icon="changed"
                testID="event-changed"
                text={changedText(e) ?? ""}
              />
            ) : null}
            <Heading ref={titleRef} testID="event-title">
              {eventTitle(e)}
            </Heading>
            <Text tone="muted" testID="event-team-line">
              {EVENT.teamLine(data.team.name, data.season.name)}
            </Text>
          </View>
          <View style={styles.block}>
            {e.cancelled ? (
              <StruckText variant="label" testID="event-when">
                {when}
              </StruckText>
            ) : (
              <Text variant="label" testID="event-when">
                {when}
              </Text>
            )}
            {e.arriveTime ? (
              <Text testID="event-arrive">{EVENT.arrive(timeLabel(e.arriveTime))}</Text>
            ) : null}
            {e.homeAway ? (
              <Text testID="event-homeaway">{e.homeAway === "home" ? EVENT.home : EVENT.away}</Text>
            ) : null}
            <Text testID="event-location">{e.location}</Text>
            {e.notes ? <Text testID="event-notes">{e.notes}</Text> : null}
          </View>
          {shown.length > 0 ? (
            <View style={styles.children} testID="event-children">
              {shown.map((c) => (
                <View key={c.id} style={styles.chip} accessible testID={`event-child-${c.id}`}>
                  {c.colorSlot === null ? null : (
                    <ChildMark name={c.name} colorSlot={c.colorSlot} size={30} />
                  )}
                  <Text variant="label">{EVENT_SHEET.childTeam(c.name, data.team.name)}</Text>
                </View>
              ))}
            </View>
          ) : null}
          <EventChatSection
            scope={scope}
            event={{ id: e.id, kind: e.kind, date: e.date }}
            teamName={data.team.name}
          />
          {reply ? (
            <Button
              label={EVENT_SHEET.reply}
              testID="event-reply"
              onPress={() => {
                const about = { id: e.id, kind: e.kind, date: e.date };
                if (overRoom) replyInRoomBelow(scope.teamId, about);
                else router.push(roomHref(scope.stack, scope.teamId, about) as never);
              }}
            />
          ) : null}
          {next ? (
            <Row
              eyebrow={{ text: EVENT_SHEET.next(next.kind), testID: "event-next-label" }}
              title={EVENT_SHEET.nextWhen(nextUpDay(next), timeLabel(next.startTime))}
              accessibilityLabel={`${EVENT_SHEET.next(next.kind)}, ${EVENT_SHEET.nextWhen(nextUpDay(next), timeLabel(next.startTime))}`}
              testID="event-next"
              onPress={() => {
                if (origin) markOpenedFrom(scope.teamId, origin);
                const to = where.event(scope, next.id);
                router.replace((overRoom ? overRoomHref(to) : to) as never);
              }}
            />
          ) : null}
        </>
      ) : null}
    </RouteSheet>
  );
}
