import { Stack } from "expo-router";
import { type ComponentRef, useRef } from "react";
import { View } from "react-native";
import { useFocusWhenReady } from "@/a11y/focus";
import { useLeague } from "@/features/admin/useLeagueQueries";
import { LEAGUE } from "@/features/admin/wording";
import { LoadError } from "@/features/common/errors";
import { useStringParam } from "@/features/common/params";
import { ClubMemberRow } from "@/features/start/ClubMemberRow";
import { Heading, makeStyles, Placeholder, Screen, Text } from "@/ui";

const useStyles = makeStyles((t) => ({ list: { gap: t.space.sm } }));

/**
 * Member organizations, M1 (spec US1 scenario 6): every current member's name, alphabetically, as plain rows that open
 * nothing, then two explanation lines. Reads the league's detail (no endpoint of its own). Focus: the title. The Back bar
 * reads "Back" (as on every screen) and returns to the league page.
 */
export default function LeagueMembers() {
  const styles = useStyles();
  const leagueId = useStringParam("leagueId");
  const league = useLeague(leagueId);
  const titleRef = useRef<ComponentRef<typeof Text>>(null);
  useFocusWhenReady(titleRef, league.isSuccess);
  const data = league.data;
  return (
    <Screen scroll>
      <Stack.Screen options={{ title: LEAGUE.membersTitle }} />
      {league.isError ? (
        <LoadError error={league.error} onRetry={() => void league.refetch()} />
      ) : null}
      {league.isPending ? <Placeholder /> : null}
      {data ? (
        <>
          <Heading ref={titleRef} testID="league-members-title">
            {LEAGUE.membersTitle}
          </Heading>
          <Text tone="muted">{LEAGUE.inLeague(data.name)}</Text>
          {data.members.length === 0 ? <Text tone="muted">{LEAGUE.membersEmpty}</Text> : null}
          <View style={styles.list}>
            {data.members.map((m) => (
              <ClubMemberRow
                key={m.id}
                leagueId={leagueId}
                member={m}
                canInvite={data.permissions.includes("league_clubs.manage")}
              />
            ))}
          </View>
          <Text tone="muted">{LEAGUE.membersExplain}</Text>
          <Text tone="muted">{LEAGUE.membersContact}</Text>
        </>
      ) : null}
    </Screen>
  );
}
