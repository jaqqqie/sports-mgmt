import { weekdayName } from "@sm/domain";
import { useQuery } from "@tanstack/react-query";
import { useFocusEffect, useRouter, useScrollToTop } from "expo-router";
import { type ComponentRef, useCallback, useMemo, useRef, useState } from "react";
import type { ScrollView } from "react-native";
import { View } from "react-native";
import { useFocusWhenReady } from "@/a11y/focus";
import { api } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { setGoneNotice, useGoneNotice } from "@/features/admin/goneNotice";
import { useChatRooms } from "@/features/chat/useChatRooms";
import { LoadError } from "@/features/common/errors";
import { markOpenedFrom } from "@/features/notices/origin";
import { SCHEDULE_EMPTY_BODY } from "@/features/schedules/wording";
import {
  Button,
  EmptyState,
  type Heading,
  makeStyles,
  Banner as NoticeBanner,
  Placeholder,
  Screen,
} from "@/ui";
import { HomeFilter } from "./HomeFilter";
import { HomeHeader } from "./HomeHeader";
import { chatLineFor, fillTarget, forChild, nextUpOf, thisWeekOf } from "./homeEvents";
import { NeedsYou } from "./NeedsYou";
import { NextUpCard } from "./NextUpCard";
import { NoChildren } from "./NoChildren";
import { eventTarget } from "./openEvent";
import { ThisWeek } from "./ThisWeek";
import { useFamilyEvents } from "./useFamilyEvents";
import { useKidsCount } from "./useKidsCount";
import { useOpeners } from "./useOpeners";
import { HOME, isoOfDate } from "./wording";

const useStyles = makeStyles((t) => ({ part: { gap: t.space.md } }));

/** Initials of the adult: first letters of the first and last name. */
function initialsOf(p: { firstName: string; lastName: string } | null | undefined): string {
  if (!p) return "";
  return `${p.firstName.charAt(0)}${p.lastName.charAt(0)}`.toUpperCase();
}

/**
 * Home, the landing screen (G-1): the weekday header, a child filter (two or more children), one big Next up card with the team chat's
 * latest line, This week (the next 7 days), Full schedule and Needs you. Each part loads on its own and fails on its own. Focus opens
 * on the heading; Back from an event or an account page returns focus to what opened it. A second press of the Home tab scrolls to the top.
 */
export function HomeScreen() {
  const router = useRouter();
  const styles = useStyles();
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  useScrollToTop(scrollRef);
  const titleRef = useRef<ComponentRef<typeof Heading>>(null);
  useFocusWhenReady(titleRef, true);
  const { refFor, opened } = useOpeners(titleRef);

  const kidsRead = useQuery({ queryKey: queryKeys.children, queryFn: api.listChildren });
  const kidList = kidsRead.data?.children ?? [];
  const slots = useMemo(
    () => new Map((kidsRead.data?.children ?? []).map((k) => [k.id, k.colorSlot])),
    [kidsRead.data],
  );
  const [chosen, setChosen] = useState<string | null>(null);
  // A child who is gone from the list falls back to Everyone.
  const filter = chosen !== null && slots.has(chosen) ? chosen : null;
  const { query, events } = useFamilyEvents({ fillThrough: (all) => fillTarget(all, filter) });
  const me = useQuery({ queryKey: queryKeys.me, queryFn: api.me });
  const isAdmin = (me.data?.admin.orgCount ?? 0) + (me.data?.admin.leagueCount ?? 0) > 0;
  const rooms = useChatRooms();
  const goneNotice = useGoneNotice();
  // The "no longer ..." message stays until Home loses focus, as on Family.
  useFocusEffect(useCallback(() => () => setGoneNotice(null), []));
  const { refetch } = query;
  useRefreshOnFocus(refetch);
  // The chat line moves while Home is out of sight: read the rooms again when it comes back.
  useRefreshOnFocus(rooms.refetch);

  const visible = forChild(events, filter);
  const next = nextUpOf(visible);
  const week = thisWeekOf(visible, next);
  const loaded = query.data !== undefined;
  const kids = useKidsCount(loaded && events.length === 0);
  const none = loaded && events.length === 0;
  const chat = next ? chatLineFor(rooms.data?.active, next.team.id) : null;

  const open = (id: string, e: (typeof events)[number]) => {
    opened(id);
    router.push(eventTarget(e, "home", filter) as never);
  };

  return (
    <Screen scroll scrollRef={scrollRef} headerless>
      <HomeHeader
        title={weekdayName(isoOfDate(new Date()))}
        titleRef={titleRef}
        initials={initialsOf(me.data?.profile)}
        avatarRef={refFor("home-avatar")}
        bellRef={refFor("home-bell")}
        adminRef={refFor("home-admin")}
        onAdmin={
          isAdmin
            ? () => {
                opened("home-admin");
                // Switch tabs, then pop that stack: admin mode always opens on Season.
                router.navigate("/(tabs)/admin");
                router.dismissAll();
              }
            : undefined
        }
        onAccount={() => {
          opened("home-avatar");
          router.push("/(tabs)/home/account");
        }}
        onActivity={() => {
          opened("home-bell");
          router.push("/(tabs)/home/activity");
        }}
      />
      {goneNotice ? <NoticeBanner kind="info" message={goneNotice} /> : null}
      {kidList.length >= 2 ? (
        <HomeFilter kids={kidList} chosen={filter} onChoose={setChosen} />
      ) : null}
      <View testID="home-next" style={styles.part}>
        {query.isError ? (
          <LoadError
            error={query.error}
            onRetry={() =>
              void (query.isFetchNextPageError ? query.fetchNextPage() : query.refetch())
            }
          />
        ) : null}
        {!loaded && !query.isError ? <Placeholder kind="card" /> : null}
        {loaded && next ? (
          <NextUpCard
            ref={refFor("home-next-card")}
            event={next}
            chat={chat}
            slots={slots}
            onPress={() => open("home-next-card", next)}
          />
        ) : null}
        {loaded && !next && !none ? (
          <EmptyState
            testID="home-next-empty"
            title={HOME.nothingScheduled}
            body={SCHEDULE_EMPTY_BODY}
          />
        ) : null}
        {none && kids.loading ? <Placeholder kind="card" /> : null}
        {none && !kids.loading && kids.error ? (
          <LoadError error={kids.error} onRetry={kids.retry} />
        ) : null}
        {none && !kids.loading && !kids.error && kids.count === 0 ? <NoChildren /> : null}
        {none && !kids.loading && !kids.error && kids.count > 0 ? (
          <EmptyState
            testID="home-next-empty"
            title={HOME.nothingScheduled}
            body={SCHEDULE_EMPTY_BODY}
          />
        ) : null}
      </View>
      {(!loaded && !query.isError) || (loaded && next) ? (
        <ThisWeek
          events={week}
          loading={!loaded}
          slots={slots}
          onOpen={(e) => open(`home-week-row-${e.id}`, e)}
          refFor={refFor}
        />
      ) : null}
      {loaded && events.length > 0 ? (
        <Button
          label={HOME.fullSchedule}
          variant="secondary"
          // Switch tabs (NAVIGATE pushes a second copy when Schedule's stack is deeper than its root), then pop that stack to its root.
          onPress={() => {
            router.navigate("/(tabs)/schedule");
            router.dismissAll();
          }}
          testID="home-full-schedule"
        />
      ) : null}
      <NeedsYou
        refFor={refFor}
        onAct={(item, openerId) => {
          opened(openerId);
          // Today's pages, in the Family stack as from Activity or a link (016 navigation contract); Back returns here.
          markOpenedFrom(item.code, "home");
          router.push(
            { pathname: "/(tabs)/kids/sign-up", params: { c: item.code } },
            { withAnchor: true },
          );
        }}
      />
    </Screen>
  );
}
