import { useQuery } from "@tanstack/react-query";
import { useFocusEffect, useRouter, useScrollToTop } from "expo-router";
import { type ComponentRef, useCallback, useRef } from "react";
import type { ScrollView } from "react-native";
import { useFocusWhenReady } from "@/a11y/focus";
import { api } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { setGoneNotice, useGoneNotice } from "@/features/admin/goneNotice";
import { markOpenedFrom } from "@/features/notices/origin";
import { type Heading, Banner as NoticeBanner, Screen } from "@/ui";
import { HomeBanner } from "./Banner";
import { HomeChat } from "./HomeChat";
import { HomeHeader } from "./HomeHeader";
import { NeedsYou } from "./NeedsYou";
import { NextUp } from "./NextUp";
import { eventTarget } from "./openEvent";
import { NEXT_UP_COUNT, useFamilyEvents } from "./useFamilyEvents";
import { useKidsCount } from "./useKidsCount";
import { useOpeners } from "./useOpeners";
import { eventsToday, headingDate, isoOfDate } from "./wording";

/** Initials of the adult: first letters of the first and last name. */
function initialsOf(p: { firstName: string; lastName: string } | null | undefined): string {
  if (!p) return "";
  return `${p.firstName.charAt(0)}${p.lastName.charAt(0)}`.toUpperCase();
}

/**
 * Home, the landing screen (spec US1; FR-003 to FR-005, FR-009): the header, today's banner, Needs you (016), Next up and Chat. Each part loads on its own
 * and fails on its own. Focus opens on the heading; Back from an event, an account page or a room returns focus to what opened it.
 * A second press of the Home tab scrolls to the top.
 */
export function HomeScreen() {
  const router = useRouter();
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  useScrollToTop(scrollRef);
  const titleRef = useRef<ComponentRef<typeof Heading>>(null);
  useFocusWhenReady(titleRef, true);
  const { refFor, opened } = useOpeners(titleRef);

  const { query, events } = useFamilyEvents({ keepFillingToday: true });
  const me = useQuery({ queryKey: queryKeys.me, queryFn: api.me });
  const goneNotice = useGoneNotice();
  // The "no longer ..." message stays until Home loses focus, as on Family.
  useFocusEffect(useCallback(() => () => setGoneNotice(null), []));
  const { refetch } = query;
  useRefreshOnFocus(refetch);

  const cards = events.filter((e) => e.date === e.orgToday);
  const rest = events.filter((e) => e.date !== e.orgToday);
  // Nothing on today: the next event is the one card, and Next up starts after it.
  const next = cards.length === 0 ? rest[0] : undefined;
  const nextUp = (cards.length === 0 ? rest.slice(1) : rest).slice(0, NEXT_UP_COUNT);
  const loaded = query.data !== undefined;
  const kids = useKidsCount(loaded && events.length === 0);

  const open = (id: string, e: (typeof events)[number]) => {
    opened(id);
    router.push(eventTarget(e, "home") as never);
  };

  return (
    <Screen scroll scrollRef={scrollRef} clearStatusBar>
      <HomeHeader
        title={headingDate(isoOfDate(new Date()))}
        titleRef={titleRef}
        summary={loaded ? eventsToday(cards.length) : null}
        initials={initialsOf(me.data?.profile)}
        avatarRef={refFor("home-avatar")}
        bellRef={refFor("home-bell")}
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
      <HomeBanner
        query={query}
        cards={cards}
        next={next}
        kids={kids}
        onOpen={(e) => open(`home-card-${e.id}`, e)}
        refFor={refFor}
      />
      <NeedsYou
        refFor={refFor}
        onAct={(item, openerId) => {
          opened(openerId);
          // Today's pages, in the Family stack as from Activity or a link (016 navigation contract); Back returns here.
          if (item.kind === "confirm_guardian") {
            markOpenedFrom(item.child.id, "home");
            router.push(
              {
                pathname: "/(tabs)/kids/[childId]/confirm/[inviteId]",
                params: { childId: item.child.id, inviteId: item.inviteId },
              },
              { withAnchor: true },
            );
          } else {
            markOpenedFrom(item.code, "home");
            router.push(
              { pathname: "/(tabs)/kids/sign-up", params: { c: item.code } },
              { withAnchor: true },
            );
          }
        }}
      />
      <NextUp
        events={nextUp}
        loading={!loaded && !query.isError}
        onOpen={(e) => open(`home-next-row-${e.id}`, e)}
        refFor={refFor}
      />
      <HomeChat
        refFor={refFor}
        onOpen={(teamId) => {
          opened(`home-chat-row-${teamId}`);
          router.push({ pathname: "/(tabs)/home/chat/[teamId]", params: { teamId } } as never);
        }}
      />
    </Screen>
  );
}
