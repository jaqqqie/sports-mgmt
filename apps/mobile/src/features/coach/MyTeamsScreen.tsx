import { useRouter, useScrollToTop } from "expo-router";
import { type ComponentRef, useCallback, useMemo, useRef } from "react";
import type { ScrollView } from "react-native";
import { useInitialFocus, useReturnFocus } from "@/a11y/focus";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { useChatRooms } from "@/features/chat/useChatRooms";
import type { Go } from "@/features/manage/nav";
import { type Heading, Screen, Text } from "@/ui";
import { MyTeamsSection } from "./MyTeamsSection";
import { useTeamsNotice } from "./teamsNotice";
import { useMyTeams } from "./useMyTeams";

/**
 * The Teams tab's root (038; the coach's part of the old Manage root): "My teams", one card per team. Focus: the heading; on return
 * the control that opened the page left, else the one-shot notice ("You stepped down from ..."), else the heading.
 */
export function MyTeamsScreen() {
  const router = useRouter();
  const teams = useMyTeams();
  const rooms = useChatRooms();
  const notice = useTeamsNotice();
  const headingRef = useRef<ComponentRef<typeof Heading>>(null);
  const noticeRef = useRef<ComponentRef<typeof Text>>(null);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  useInitialFocus(headingRef);
  useScrollToTop(scrollRef);
  const latest = useRef(() => {});
  latest.current = () => {
    void teams.refetch();
    void rooms.refetch();
  };
  useRefreshOnFocus(useCallback(() => latest.current(), []));
  const fallback = useMemo(
    () => ({
      get current() {
        return noticeRef.current ?? headingRef.current;
      },
    }),
    [],
  );
  const remember = useReturnFocus(fallback);
  const go: Go = (opener, href) => {
    remember(opener);
    router.push(href as never);
  };
  const inRoom = (teamId: string) => rooms.data?.active.some((r) => r.teamId === teamId) ?? false;
  return (
    <Screen scroll scrollRef={scrollRef} testID="my-teams-root" headerless>
      {notice ? (
        <Text ref={noticeRef} testID="my-teams-notice" accessibilityLiveRegion="polite" accessible>
          {notice}
        </Text>
      ) : null}
      <MyTeamsSection teams={teams} inRoom={inRoom} go={go} headingRef={headingRef} />
    </Screen>
  );
}
