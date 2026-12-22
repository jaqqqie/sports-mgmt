import type { ScheduleCounts, TeamSchedule } from "@sm/contracts";
import { chatListTime } from "@sm/domain";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { type ComponentRef, type RefObject, useRef } from "react";
import { isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { chatApi } from "@/features/chat/chatApi";
import { TEAM_CHAT_ROW } from "@/features/chat/wording";
import { LoadError } from "@/features/common/errors";
import { where } from "@/features/schedules/routes";
import type { Scope } from "@/features/schedules/scheduleApi";
import type { useTeamSchedule } from "@/features/schedules/useTeamSchedule";
import { CARD, scheduleCounts } from "@/features/schedules/wording";
import { type Heading, ListCard, ListRow, ListSection, Placeholder, type Tappable } from "@/ui";
import { TEAM_PAGE } from "./wording";

/** "Next: practice Tue, Aug 3, 6:00 PM" and "15 to come · 3 games", or that nothing is planned. Counts are the server's. */
function scheduleLines(counts: ScheduleCounts, upcoming: TeamSchedule["upcoming"]): string[] {
  if (counts.toCome + counts.cancelledToCome === 0) return [CARD.empty];
  const next = upcoming.find((e) => e.cancelled === null);
  return [
    ...(next ? [CARD.next(next.kind, next.date, next.startTime)] : []),
    scheduleCounts(counts.toCome, counts.gamesToCome),
  ];
}

/**
 * The team page's ways to the schedule and the chat (040 A4), with Add event for those who may. Each is left out when its read answers 404
 * (this adult can't see it); with neither, nothing shows. A chat that fails to load is left out as well: the page is as it was.
 * Focus: Add event returns to the heading, a row to itself.
 */
export function TeamLinks({
  scope,
  schedule,
  remember,
}: {
  scope: Extract<Scope, { kind: "admin" }>;
  /** The page's own read, which its top card and settings use too. */
  schedule: ReturnType<typeof useTeamSchedule>;
  /** The page's `useReturnFocus` remember function. */
  remember: (opener: RefObject<unknown>) => void;
}) {
  const router = useRouter();
  const heading = useRef<ComponentRef<typeof Heading>>(null);
  const scheduleRow = useRef<ComponentRef<typeof Tappable>>(null);
  const chatRow = useRef<ComponentRef<typeof Tappable>>(null);
  const { orgId, seasonId, divisionId, teamId } = scope;
  const room = useQuery({
    queryKey: queryKeys.chatRoom(teamId),
    queryFn: () => chatApi.room(teamId),
    retry: false,
  });
  useRefreshOnFocus(room.refetch);

  const data = schedule.data;
  const hidden = isApiError(schedule.error) && schedule.error.status === 404;
  const chat = room.data;
  if (hidden && !chat) return null;
  const last = chat?.lastPost
    ? TEAM_CHAT_ROW.last(chatListTime(chat.lastPost.localDate, chat.lastPost.localTime, chat.today))
    : TEAM_CHAT_ROW.none;
  const canAdd = !hidden && data !== undefined && (data.can.addGame || data.can.addPractice);
  return (
    <ListSection
      testID="team-links"
      title={TEAM_PAGE.links(!hidden, chat !== undefined)}
      headingRef={heading}
      headingTestID="team-links-heading"
      action={
        canAdd
          ? {
              label: CARD.addEvent,
              testID: "schedule-add-event",
              onPress: () => {
                remember(heading);
                router.push(where.add(scope) as never);
              },
            }
          : undefined
      }
    >
      {schedule.isError && !hidden && !data ? (
        <LoadError error={schedule.error} onRetry={() => void schedule.refetch()} />
      ) : null}
      {schedule.isPending ? <Placeholder kind="card" /> : null}
      <ListCard>
        {data && !hidden ? (
          <ListRow
            ref={scheduleRow}
            icon="schedule"
            title={CARD.heading}
            details={scheduleLines(data.counts, data.upcoming)}
            testID="schedule-see-all"
            onPress={() => {
              remember(scheduleRow);
              router.push(where.schedule(scope) as never);
            }}
          />
        ) : null}
        {chat ? (
          <ListRow
            ref={chatRow}
            icon="chat"
            title={TEAM_CHAT_ROW.title}
            details={[last]}
            testID="team-chat-row"
            onPress={() => {
              remember(chatRow);
              router.push({
                pathname:
                  "/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/chat",
                params: { orgId, seasonId, divisionId, teamId },
              });
            }}
          />
        ) : null}
      </ListCard>
    </ListSection>
  );
}
