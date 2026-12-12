import { useRouter, useScrollToTop } from "expo-router";
import { type ComponentRef, type RefObject, useCallback, useMemo, useRef, useState } from "react";
import type { ScrollView } from "react-native";
import { useInitialFocus, useReturnFocus } from "@/a11y/focus";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { useChatRooms } from "@/features/chat/useChatRooms";
import { useTeamsNotice } from "@/features/coach/teamsNotice";
import { useMyTeams } from "@/features/coach/useMyTeams";
import { StatusBarSpacer } from "@/onboarding/StatusBarSpacer";
import { Heading, Row, Screen, Text } from "@/ui";
import { MyTeamsSection } from "./MyTeamsSection";
import type { Go } from "./nav";
import { OrgSection } from "./OrgSection";
import { SearchField, SearchResultsView } from "./Search";
import { search } from "./searchResults";
import { ToDo } from "./ToDo";
import { todoRows } from "./todoRows";
import { useManageData } from "./useManageData";
import { MANAGE } from "./wording";

/**
 * The Manage root (020 US1): one screen for every adult who sees the tab. "Manage", then the parts that apply, in order: search and
 * To do (an admin whose check is fresh), My teams (a coach), the org section (an admin whose check is fresh), or 015's row
 * "Organizations and leagues" (an admin whose check is not fresh: it opens today's Admin root behind the check). No focal block.
 * Focus: "Manage"; on return, the control that opened the page left (the notice, else "Manage", when it is gone).
 *
 * The Screen's test id says what the e2e step `_lib/open-org-page.yaml` needs: `manage-root-loading` while the admin lists load,
 * `manage-root-one` once they say the adult administers exactly one org or league (where today's Admin root landed), else `manage-root`.
 */
export function ManageScreen() {
  const router = useRouter();
  const [text, setText] = useState("");
  const [searchOn, setSearchOn] = useState(false);
  const data = useManageData({ searchOn });
  const { isCoach, isAdmin, fresh } = data;
  const teams = useMyTeams({ enabled: isCoach });
  const rooms = useChatRooms({ enabled: isCoach });
  const notice = useTeamsNotice();

  const titleRef = useRef<ComponentRef<typeof Heading>>(null);
  const noticeRef = useRef<ComponentRef<typeof Text>>(null);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const adminRowRef = useRef<ComponentRef<typeof Row>>(null);
  useInitialFocus(titleRef);
  useScrollToTop(scrollRef);
  // Everything the root shows is read again when it is focused again; one stable callback over this render's reads (a new one each
  // render would make the focus effect run, and refetch, on every render).
  const latest = useRef(() => {});
  latest.current = () => {
    if (isCoach) {
      void teams.refetch();
      void rooms.refetch();
    }
    data.refetchAll();
  };
  const refresh = useCallback(() => latest.current(), []);
  useRefreshOnFocus(refresh);
  // The notice when it is showing, else the title.
  const fallback = useMemo(
    () => ({
      get current() {
        return noticeRef.current ?? titleRef.current;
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

  const admin = isAdmin && fresh;
  const results = admin
    ? search(text, { ...data.searchSource, myTeams: isCoach ? teams.data : undefined })
    : null;
  const rows = todoRows(data.reads);
  const listsFailed = data.orgs.isError ? data.orgs.error : data.leagues.error;
  const total = data.orgList.length + data.leagueList.length;
  const screenId = data.listsPending
    ? "manage-root-loading"
    : admin && !listsFailed && total === 1
      ? "manage-root-one"
      : "manage-root";

  return (
    <Screen scroll scrollRef={scrollRef} testID={screenId}>
      <StatusBarSpacer />
      <Heading ref={titleRef} level="display" testID="manage-title">
        {MANAGE.title}
      </Heading>
      {notice ? (
        <Text ref={noticeRef} testID="my-teams-notice" accessibilityLiveRegion="polite" accessible>
          {notice}
        </Text>
      ) : null}
      {admin ? (
        <SearchField value={text} onChange={setText} onFirstFocus={() => setSearchOn(true)} />
      ) : null}
      {results ? (
        <SearchResultsView results={results} pending={data.searchPending} go={go} />
      ) : (
        <>
          {admin ? (
            <ToDo
              rows={rows}
              several={data.orgList.length > 1}
              pending={data.todoPending}
              failed={data.todoFailed[0]?.error ?? null}
              onRetry={data.retryTodo}
              go={go}
            />
          ) : null}
          {isCoach ? <MyTeamsSection teams={teams} inRoom={inRoom} go={go} /> : null}
          {admin ? (
            <OrgSection
              orgs={data.byOrg}
              leagues={data.leagueList}
              pending={data.listsPending}
              failed={listsFailed}
              onRetry={() => {
                if (data.orgs.isError) void data.orgs.refetch();
                if (data.leagues.isError) void data.leagues.refetch();
              }}
              go={go}
            />
          ) : null}
          {/* An admin whose check is not fresh: one row to today's Admin root, behind the check (015 FR-010, 020 AS-5). */}
          {isAdmin && !fresh ? (
            <Row
              ref={adminRowRef}
              testID="manage-admin-row"
              title={MANAGE.adminRow}
              onPress={() =>
                go(adminRowRef as RefObject<unknown>, {
                  pathname: "/(tabs)/admin/orgs",
                  params: {},
                })
              }
            />
          ) : null}
        </>
      )}
    </Screen>
  );
}
