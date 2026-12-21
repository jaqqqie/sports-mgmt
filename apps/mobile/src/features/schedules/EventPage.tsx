import type { EditConflict } from "@sm/contracts";
import { changedText, dayLabelLong, eventTitle, timeLabel, timeRange } from "@sm/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useFocusEffect, useRouter } from "expo-router";
import { type ComponentRef, type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { announce } from "@/a11y/announce";
import { focusNode, useFocusWhenReady } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { overRoomHref, useOpenedFromRoom, useOverRoom } from "@/features/chat/roomBelow";
import { ActionError, isNotFound, LoadError, retryTransient } from "@/features/common/errors";
import { useOriginBack } from "@/features/notices/useOriginBack";
import { ConflictBanner } from "@/features/seasons/ConflictBanner";
import { Button, Card, ConfirmDialog, Heading, Placeholder, Screen, StatusLabel, Text } from "@/ui";
import { CancelSheet, isPageError } from "./CancelSheet";
import { EventChatSection } from "./EventChatSection";
import { HistoryCard } from "./HistoryCard";
import { eventRemoved, lostAccess } from "./lostAccess";
import { where } from "./routes";
import { type Scope, scheduleApi } from "./scheduleApi";
import { postDeleted, takeSaved } from "./scheduleNotice";
import { cachedChildName, eventKey, refreshSchedules } from "./useTeamSchedule";
import { cancelledLine, EVENT, FORM } from "./wording";

type Conflict = Pick<EditConflict, "changedBy" | "changedAt">;

/**
 * The event page, in its three variants (US3, US4, US5-3; FR-005..FR-010): the title, `<team> · <season>`, date and time, Arrive by, Home
 * or Away, place, notes, "Cancelled · <Reason>", "Changed: was …", and the buttons the server's `can` allows (Edit event, Cancel event,
 * Delete; a guardian's has none). The admin's page also holds the History card. Delete asks first; a conflict, an ended or cancelled
 * event, or an archived team shows its sentence here and the page refetches. A 404 on the next load is lost access (announced, then the
 * stack's root); a 410 is "removed from the schedule" and the team schedule (`eventRemoved`). Focus: the title; back from Edit with a save, the title, announced
 * "Saved."; back from Edit otherwise, Edit event; Keep it, Cancel event; a cancel, the title; the delete dialog's Cancel, Delete.
 * Back returns to Activity when it was opened from a notice (`useOriginBack`).
 */
export function EventPage({ scope, eventId }: { scope: Scope; eventId: string }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const originBack = useOriginBack(scope.teamId);
  const query = useQuery({
    queryKey: eventKey(scope, eventId),
    queryFn: () => scheduleApi.event(scope, eventId),
    retry: retryTransient,
  });
  useRefreshOnFocus(query.refetch);
  const data = query.data;
  const e = data?.event;

  const titleRef = useRef<ComponentRef<typeof Heading>>(null);
  const editRef = useRef<ComponentRef<typeof Button>>(null);
  const cancelRef = useRef<ComponentRef<typeof Button>>(null);
  const deleteRef = useRef<ComponentRef<typeof Button>>(null);
  const [sheet, setSheet] = useState(false);
  const [asking, setAsking] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const leaving = useRef(false);
  const opener = useRef<RefObject<unknown> | null>(null);
  const seen = useRef(false);
  useFocusWhenReady(titleRef, e !== undefined);

  // Back from Edit: after a save the title, announced "Saved."; else the button that opened it.
  useFocusEffect(
    useCallback(() => {
      if (!seen.current) {
        seen.current = true;
        return;
      }
      if (takeSaved()) {
        announce(EVENT.saved);
        setNotice(EVENT.saved);
        setConflict(null);
        focusNode(titleRef.current);
      } else if (opener.current) {
        focusNode(opener.current.current ?? titleRef.current);
      }
      opener.current = null;
    }, []),
  );

  const names = { team: data?.team.name, org: data?.org.name };
  const lostRef = useRef(names);
  lostRef.current = { ...lostRef.current, ...stripUndefined(names) };
  const overRoom = useOverRoom();
  const fromRoom = useOpenedFromRoom();
  const goneNow = useCallback(
    (how: "root" | "back") => {
      if (leaving.current) return;
      leaving.current = true;
      lostAccess(scope, { ...lostRef.current, child: cachedChildName(queryClient, scope) }, how);
    },
    [scope, queryClient],
  );
  useEffect(() => {
    if (isNotFound(query.error)) goneNow("root");
  }, [query.error, goneNow]);
  useEffect(() => {
    if (isApiError(query.error, "gone") && !leaving.current) {
      leaving.current = true;
      eventRemoved(scope, overRoom);
    }
  }, [query.error, scope, overRoom]);

  /** What the page says for an error that is about the event itself; true when it was one. */
  const refused = useCallback(
    (error: unknown): boolean => {
      if (!isApiError(error)) return false;
      if (error.status === 404) {
        goneNow("root");
        return true;
      }
      const text: Partial<Record<string, string>> = {
        event_ended: EVENT.ended,
        event_cancelled: EVENT.wasCancelled,
        season_archived: FORM.archived.season_archived,
        team_archived: FORM.archived.team_archived,
      };
      if (error.code === "edit_conflict") {
        setNotice(null);
        setConflict(error.conflict ?? { changedBy: null, changedAt: new Date().toISOString() });
      } else if (error.code === "gone") {
        if (!leaving.current) {
          leaving.current = true;
          eventRemoved(scope, overRoom);
        }
        return true;
      } else if (text[error.code]) {
        setConflict(null);
        setNotice(text[error.code] ?? null);
      } else return false;
      void query.refetch();
      return true;
    },
    [goneNow, query, scope, overRoom],
  );

  const remove = useMutation({
    mutationFn: () => scheduleApi.remove(scope, eventId, { expectedVersion: e?.version ?? 1 }),
    onMutate: () => {
      setNotice(null);
      setConflict(null);
    },
    onSuccess: async () => {
      leaving.current = true;
      // Opened from Activity or a chat room, Back goes to a page that reads no one-shot: say it here, or "Deleted." would wait for the next list.
      if (originBack.headerLeft || fromRoom) announce(EVENT.deleted);
      else postDeleted();
      void refreshSchedules(queryClient, scope);
      router.back();
    },
    onError: (error) => void refused(error),
  });

  const cancelled = async () => {
    setSheet(false);
    setNotice(null);
    setConflict(null);
    await refreshSchedules(queryClient, scope, { event: eventId });
    announce(EVENT.cancelledAnnounce);
    focusNode(titleRef.current);
  };

  const can = data?.can;
  const failure = remove.error && !isPageError(remove.error) ? remove.error : null;

  return (
    <Screen scroll>
      <Stack.Screen options={{ title: data ? eventTitle(data.event) : "", ...originBack }} />
      {query.isError && !isNotFound(query.error) && !isApiError(query.error, "gone") ? (
        <LoadError error={query.error} onRetry={() => void query.refetch()} />
      ) : null}
      {query.isPending ? <Placeholder /> : null}
      {data && e ? (
        <>
          <Heading ref={titleRef} testID="event-title">
            {eventTitle(e)}
          </Heading>
          <Text tone="muted" testID="event-team-line">
            {EVENT.teamLine(data.team.name, data.season.name)}
          </Text>
          {notice ? (
            <Text accessibilityRole="alert" accessibilityLiveRegion="polite" testID="event-notice">
              {notice}
            </Text>
          ) : null}
          {conflict ? <ConflictBanner testID="event-conflict" conflict={conflict} /> : null}
          <Card>
            <Text variant="label" testID="event-when">
              {`${dayLabelLong(e.date)} · ${timeRange(e.startTime, e.endTime)}`}
            </Text>
            {e.arriveTime ? (
              <Text testID="event-arrive">{EVENT.arrive(timeLabel(e.arriveTime))}</Text>
            ) : null}
            {e.homeAway ? (
              <Text testID="event-homeaway">{e.homeAway === "home" ? EVENT.home : EVENT.away}</Text>
            ) : null}
            <Text testID="event-location">{e.location}</Text>
            {e.notes ? <Text testID="event-notes">{e.notes}</Text> : null}
            {e.cancelled ? (
              <StatusLabel
                tone="danger"
                testID="event-cancelled"
                text={cancelledLine(e.cancelled)}
              />
            ) : null}
            {changedText(e) ? <Text testID="event-changed">{changedText(e)}</Text> : null}
          </Card>
          {scope.kind === "teams" ? (
            <EventChatSection
              scope={scope}
              event={{ id: e.id, kind: e.kind, date: e.date }}
              teamName={data.team.name}
            />
          ) : null}
          {data.history ? <HistoryCard history={data.history} /> : null}
          <ActionError error={failure} testID="event-error" onRetry={() => remove.mutate()} />
          {can?.edit ? (
            <Button
              ref={editRef}
              label={EVENT.edit}
              testID="event-edit"
              onPress={() => {
                opener.current = editRef;
                const to = where.edit(scope, eventId);
                router.push((overRoom ? overRoomHref(to) : to) as never);
              }}
            />
          ) : null}
          {can?.cancel ? (
            <Button
              ref={cancelRef}
              variant="secondary"
              label={EVENT.cancel}
              testID="event-cancel"
              onPress={() => setSheet(true)}
            />
          ) : null}
          {can?.delete ? (
            <Button
              ref={deleteRef}
              variant="danger"
              label={EVENT.delete}
              testID="event-delete"
              loading={remove.isPending}
              onPress={() => setAsking(true)}
            />
          ) : null}
          <ConfirmDialog
            visible={asking}
            title={EVENT.deleteTitle(e.kind)}
            message={EVENT.deleteMessage(e.cancelled !== null)}
            confirmLabel={EVENT.delete}
            cancelLabel={EVENT.deleteDismiss}
            destructive
            testIDPrefix="event-delete"
            onCancel={() => {
              setAsking(false);
              focusNode(deleteRef.current);
            }}
            onConfirm={() => {
              setAsking(false);
              remove.mutate();
            }}
          />
          {sheet ? (
            <CancelSheet
              scope={scope}
              detail={data}
              version={e.version}
              onKeep={() => {
                setSheet(false);
                focusNode(cancelRef.current);
              }}
              onCancelled={() => void cancelled()}
              onRefused={(error) => {
                setSheet(false);
                void refused(error);
              }}
            />
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}

function stripUndefined<T extends Record<string, unknown>>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}
