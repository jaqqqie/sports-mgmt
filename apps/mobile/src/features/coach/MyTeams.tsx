import { useRouter, useScrollToTop } from "expo-router";
import { type ComponentRef, type RefObject, useMemo, useRef } from "react";
import { type ScrollView, View } from "react-native";
import { useInitialFocus, useReturnFocus } from "@/a11y/focus";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { LoadError } from "@/features/common/errors";
import { StatusBarSpacer } from "@/onboarding/StatusBarSpacer";
import { Card, EmptyState, Heading, makeStyles, Placeholder, Row, Screen, Text } from "@/ui";
import { useTeamsNotice } from "./teamsNotice";
import { useMyTeams } from "./useMyTeams";
import { MY_TEAMS, myTeamCaption } from "./wording";

const useStyles = makeStyles((t) => ({ block: { gap: t.space.lg } }));

type RowRef = RefObject<ComponentRef<typeof Row> | null>;

/**
 * The My teams part of the Manage root (015; today's Teams tab root, US3-1, US3-4): "My teams", the teams the caller is on now, grouped by org (the org's name only when
 * there are several) and season. Focus: the heading; on return, the row that was opened, or the notice when it is showing.
 */
export function MyTeams({ adminRow = false }: { adminRow?: boolean }) {
  const styles = useStyles();
  const router = useRouter();
  const teams = useMyTeams();
  const notice = useTeamsNotice();
  const headingRef = useRef<ComponentRef<typeof Heading>>(null);
  const noticeRef = useRef<ComponentRef<typeof Text>>(null);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const rowRefs = useRef(new Map<string, RowRef>());
  useInitialFocus(headingRef);
  useScrollToTop(scrollRef);
  useRefreshOnFocus(teams.refetch);
  // The notice when it is showing, else the heading.
  const fallback = useMemo(
    () => ({
      get current() {
        return noticeRef.current ?? headingRef.current;
      },
    }),
    [],
  );
  const remember = useReturnFocus(fallback);
  const adminRowRef = useRef<ComponentRef<typeof Row>>(null);

  const refFor = (teamId: string): RowRef => {
    let ref = rowRefs.current.get(teamId);
    if (!ref) {
      ref = { current: null };
      rowRefs.current.set(teamId, ref);
    }
    return ref;
  };

  const orgs = teams.data?.orgs ?? [];
  const several = orgs.length > 1;
  const withTeams = orgs.filter((o) => o.seasons.some((s) => s.teams.length > 0));
  const empty = teams.isSuccess && withTeams.length === 0;
  const onlyOrg = orgs.length === 1 ? orgs[0] : undefined;

  return (
    <Screen scroll scrollRef={scrollRef}>
      <StatusBarSpacer />
      <View testID="manage-my-teams" style={styles.block}>
        <Heading ref={headingRef} level="display" testID="my-teams-heading">
          {MY_TEAMS.title}
        </Heading>
        {notice ? (
          <Text
            ref={noticeRef}
            testID="my-teams-notice"
            accessibilityLiveRegion="polite"
            accessible
          >
            {notice}
          </Text>
        ) : null}
        {teams.isError ? (
          <LoadError error={teams.error} onRetry={() => void teams.refetch()} />
        ) : null}
        {empty ? (
          <EmptyState
            testID="my-teams-empty"
            title={onlyOrg ? MY_TEAMS.empty(onlyOrg.org.name) : MY_TEAMS.emptyMany}
          />
        ) : null}
        {teams.isPending ? <Placeholder /> : null}
        {withTeams.map(({ org, seasons }) => (
          <Card key={org.id}>
            {several ? (
              <Heading level="heading" testID="my-teams-org-heading">
                {org.name}
              </Heading>
            ) : null}
            {seasons
              .filter((s) => s.teams.length > 0)
              .map(({ season, teams: rows }) => (
                <Card key={season.id}>
                  <Heading level="heading" testID="my-teams-season-heading">
                    {MY_TEAMS.seasonLine(season.name, season.status)}
                  </Heading>
                  {rows.map((row) => {
                    const ref = refFor(row.teamId);
                    return (
                      <Row
                        key={row.teamId}
                        ref={ref}
                        testID="my-teams-row"
                        title={row.teamName}
                        subtitle={myTeamCaption(row)}
                        onPress={() => {
                          remember(ref);
                          router.push({
                            pathname: "/(tabs)/admin/teams/[teamId]",
                            params: { teamId: row.teamId },
                          });
                        }}
                      />
                    );
                  })}
                </Card>
              ))}
          </Card>
        ))}
      </View>
      {/* An adult who is also an admin: one row to today's Admin area, behind its two-step check (FR-010, US3 AS-7). */}
      {adminRow ? (
        <Row
          ref={adminRowRef}
          testID="manage-admin-row"
          title="Organizations and leagues"
          onPress={() => {
            remember(adminRowRef);
            router.push("/(tabs)/admin/orgs");
          }}
        />
      ) : null}
    </Screen>
  );
}
