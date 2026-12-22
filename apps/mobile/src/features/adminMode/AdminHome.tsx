import type { LeagueSummary } from "@sm/contracts";
import { useRouter } from "expo-router";
import { type ComponentRef, useRef } from "react";
import { View } from "react-native";
import { useInitialFocus } from "@/a11y/focus";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { LeaguePage } from "@/features/admin/LeaguePage";
import { LEAGUE } from "@/features/admin/wording";
import { LoadError } from "@/features/common/errors";
import { useOpeners } from "@/features/home/useOpeners";
import { to } from "@/features/manage/nav";
import { Heading, makeStyles, Placeholder, Row, Screen } from "@/ui";
import { LeaveAdmin } from "./AdminHeader";
import { SeasonScreen } from "./SeasonScreen";
import { useAdminData } from "./useAdminData";
import { ADMIN } from "./wording";

const useStyles = makeStyles(() => ({ end: { alignItems: "flex-end" as const } }));

const Leave = () => {
  const styles = useStyles();
  return (
    <View style={styles.end}>
      <LeaveAdmin />
    </View>
  );
};

/** Several leagues and no club: which one. */
function LeagueList({ leagues }: { leagues: readonly LeagueSummary[] }) {
  const router = useRouter();
  const headingRef = useRef<ComponentRef<typeof Heading>>(null);
  useInitialFocus(headingRef);
  const { refFor, opened } = useOpeners(headingRef);
  return (
    <Screen scroll headerless testID="admin-leagues">
      <Leave />
      <Heading ref={headingRef} level="display">
        {ADMIN.leagues}
      </Heading>
      {leagues.map((l) => (
        <Row
          key={l.id}
          ref={refFor(l.id)}
          testID="admin-league-row"
          title={l.name}
          subtitle={LEAGUE.rowSecondLine(l.roleLabels, l.memberOrgCount)}
          onPress={() => {
            opened(l.id);
            router.push(to.league(l.id) as never);
          }}
        />
      ))}
    </Screen>
  );
}

/** Admin mode's root (038 A2, A9): the Season screen for a club's admin; the league page for an adult with only a league role. */
export function AdminHome() {
  const { hasClubs, hasLeagues, leagues, leagueList } = useAdminData();
  useRefreshOnFocus(leagues.refetch);
  const only = leagueList.length === 1 ? leagueList[0] : undefined;
  if (hasClubs || !hasLeagues) return <SeasonScreen />;
  if (only) return <LeaguePage leagueId={only.id} root top={<Leave />} />;
  if (leagueList.length > 1) return <LeagueList leagues={leagueList} />;
  return (
    <Screen scroll headerless testID="admin-leagues-loading">
      <Leave />
      {leagues.isError ? (
        <LoadError error={leagues.error} onRetry={() => void leagues.refetch()} />
      ) : (
        <Placeholder />
      )}
    </Screen>
  );
}
