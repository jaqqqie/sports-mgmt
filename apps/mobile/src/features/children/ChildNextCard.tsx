import type { ScheduleEvent } from "@sm/contracts";
import { type ComponentRef, type RefObject, useRef } from "react";
import { View } from "react-native";
import { LoadError } from "@/features/common/errors";
import { arriveLine } from "@/features/home/wording";
import type { useChildSchedules } from "@/features/schedules/NextBox";
import type { Where } from "@/features/schedules/routes";
import { where } from "@/features/schedules/routes";
import { CANCELLED_WORD, cancelledLine, SCHEDULE_EMPTY_BODY } from "@/features/schedules/wording";
import {
  Button,
  EmptyState,
  makeStyles,
  Placeholder,
  StatusLabel,
  StruckText,
  Tappable,
  Text,
} from "@/ui";
import { quickTeam, soonest, type WithNext } from "./soonest";
import {
  CHILD_PAGE,
  nextTeamLine,
  quickSpoken,
  teamLine,
  thenLine,
  whenLine,
  whenParts,
} from "./wording";

/** Card text stops growing at 2x, as Home's banner card: the card grows taller instead. */
const CARD_MAX_FONT_SCALE = 2;

/** Opens `href` over the child page and remembers `opener`, so Back returns focus to it (the page owns `useReturnFocus`). */
export type Go = (opener: RefObject<unknown>, href: Where | string) => void;

const useStyles = makeStyles((t) => ({
  card: {
    backgroundColor: t.color.emphasis,
    borderRadius: t.radius.lg,
    padding: t.space.lg,
    gap: t.space.xs,
    minHeight: t.size.minTapTarget,
  },
  // A cancelled event is not a focal block: the emphasis goes, so the strike reads (as Home's banner card).
  cancelled: {
    backgroundColor: t.color.surface,
    borderRadius: t.radius.lg,
    borderWidth: t.size.hairline,
    borderColor: t.color.border,
    padding: t.space.lg,
    gap: t.space.xs,
    minHeight: t.size.minTapTarget,
  },
  top: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    justifyContent: "space-between" as const,
    gap: t.space.sm,
  },
  actions: { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: t.space.sm },
}));

/** What a screen reader hears: "Next up", when, team and title, place, arrive time, the cancellation and what comes then. */
export function nextCardLabel(item: WithNext): string {
  const e = item.next;
  return [
    CHILD_PAGE.nextUp,
    whenLine(e),
    teamLine(item.team.name, e),
    e.location,
    e.arriveTime ? arriveLine(e.arriveTime) : null,
    e.cancelled ? cancelledLine(e.cancelled) : null,
    e.cancelled && item.nextOpen ? thenLine(item.nextOpen) : null,
  ]
    .filter((x): x is string => x !== null)
    .join(", ");
}

function Card({ item, onPress }: { item: WithNext; onPress: (ref: RefObject<unknown>) => void }) {
  const styles = useStyles();
  const ref = useRef<ComponentRef<typeof Tappable>>(null);
  const e: ScheduleEvent = item.next;
  // A cancelled card is a plain card in the page's colours; otherwise the emphasised block's roles (023 D6).
  const on = (role: "onEmphasis" | "onEmphasisMuted" | "emphasisTime") =>
    e.cancelled ? {} : { color: role };
  const when = whenParts(e);
  const hide = {
    importantForAccessibility: "no",
    maxFontSizeMultiplier: CARD_MAX_FONT_SCALE,
  } as const;
  return (
    <Tappable
      ref={ref}
      label={nextCardLabel(item)}
      onPress={() => onPress(ref)}
      testID="child-next-card"
    >
      <View style={e.cancelled ? styles.cancelled : styles.card}>
        <View style={styles.top}>
          <Text variant="label" {...on("onEmphasisMuted")} {...hide}>
            {CHILD_PAGE.nextUp}
          </Text>
          {e.cancelled ? <StatusLabel tone="danger" text={CANCELLED_WORD} /> : null}
        </View>
        {e.cancelled ? (
          <StruckText variant="title" {...hide}>
            {whenLine(e)}
          </StruckText>
        ) : (
          // One line, as before; only the time part is lime (FR-004).
          <Text variant="title" {...on("onEmphasis")} {...hide}>
            {when.lead}
            <Text variant="title" {...on("emphasisTime")} {...hide}>
              {when.time}
            </Text>
          </Text>
        )}
        <Text variant="body" {...on("onEmphasis")} {...hide}>
          {nextTeamLine(item.team.name, e)}
        </Text>
        <Text variant="body" {...on("onEmphasisMuted")} {...hide}>
          {e.location}
        </Text>
        {e.arriveTime ? (
          <Text variant="caption" {...on("onEmphasisMuted")} {...hide}>
            {arriveLine(e.arriveTime)}
          </Text>
        ) : null}
        {e.cancelled ? (
          <Text variant="caption" {...on("onEmphasisMuted")} {...hide}>
            {cancelledLine(e.cancelled)}
          </Text>
        ) : null}
        {e.cancelled && item.nextOpen ? (
          <Text variant="caption" {...on("onEmphasisMuted")} testID="child-next-then" {...hide}>
            {thenLine(item.nextOpen)}
          </Text>
        ) : null}
      </View>
    </Tappable>
  );
}

/**
 * Next up on the child page (018 FR-004, US1 AS-4/5): the soonest event over the child's teams, the page's one emphasised block
 * (the `emphasis` roles, as Home's banner card; 023); a tap opens its event page. With teams but nothing to come: "Nothing scheduled",
 * not emphasised. With no team: nothing. A failed read: the error box with Try again (a 404: nothing).
 */
export function ChildNextCard({
  childId,
  schedules,
  go,
}: {
  childId: string;
  schedules: ReturnType<typeof useChildSchedules>;
  go: Go;
}) {
  if (schedules.isError)
    // 014: the part's own error box with Try again; a 404 (nothing to show for this child) leaves the page as it was.
    return <LoadError error={schedules.error} onRetry={() => void schedules.refetch()} />;
  if (schedules.isPending && schedules.fetchStatus !== "idle") return <Placeholder kind="card" />;
  const items = schedules.data?.items ?? [];
  if (items.length === 0) return null;
  const item = soonest(items);
  if (!item)
    return (
      <EmptyState
        testID="child-next-empty"
        title={CHILD_PAGE.nothingScheduled}
        body={SCHEDULE_EMPTY_BODY}
      />
    );
  return (
    <Card
      item={item}
      onPress={(ref) =>
        go(ref, where.event({ kind: "guardian", childId, teamId: item.team.id }, item.next.id))
      }
    />
  );
}

/**
 * The quick actions under Next up (018 FR-005): Schedule (the team's schedule for this child) and Team chat (the team's room, only
 * when the adult is in it: `GET /v1/chat/rooms` `active`), both outline buttons, for the card's team. No Roster (spec FR-005).
 */
export function ChildQuickActions({
  childId,
  schedules,
  inRoom,
  go,
}: {
  childId: string;
  schedules: ReturnType<typeof useChildSchedules>;
  /** Whether the adult is in this team's chat room. */
  inRoom: (teamId: string) => boolean;
  go: Go;
}) {
  const styles = useStyles();
  const chatRef = useRef<ComponentRef<typeof Button>>(null);
  const scheduleRef = useRef<ComponentRef<typeof Button>>(null);
  const team = quickTeam(schedules.data?.items ?? []);
  if (!team) return null;
  return (
    <View style={styles.actions} testID="child-quick-actions">
      {inRoom(team.id) ? (
        <Button
          ref={chatRef}
          variant="secondary"
          label={CHILD_PAGE.teamChat}
          accessibilityLabel={quickSpoken(CHILD_PAGE.teamChat, team.name)}
          testID="child-quick-chat"
          onPress={() =>
            go(chatRef, { pathname: "/(tabs)/kids/chat/[teamId]", params: { teamId: team.id } })
          }
        />
      ) : null}
      <Button
        ref={scheduleRef}
        variant="secondary"
        label={CHILD_PAGE.schedule}
        accessibilityLabel={quickSpoken(CHILD_PAGE.schedule, team.name)}
        testID="child-quick-schedule"
        onPress={() =>
          go(scheduleRef, where.schedule({ kind: "guardian", childId, teamId: team.id }))
        }
      />
    </View>
  );
}
