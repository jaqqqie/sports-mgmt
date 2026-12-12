import type { LeagueSummary, OrgSummary } from "@sm/contracts";
import { useRouter, useScrollToTop } from "expo-router";
import { type ComponentRef, createRef, type RefObject, useRef } from "react";
import { type ScrollView, View } from "react-native";
import { useFocusWhenReady, useReturnFocus } from "@/a11y/focus";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { LeaguePage } from "@/features/admin/LeaguePage";
import { OrgPage } from "@/features/admin/OrgPage";
import { useAdminOrgs } from "@/features/admin/useAdminQueries";
import { useAdminLeagues } from "@/features/admin/useLeagueQueries";
import { LEAGUE } from "@/features/admin/wording";
import { LoadError } from "@/features/common/errors";
import { StatusBarSpacer } from "@/onboarding/StatusBarSpacer";
import { EmptyState, Heading, makeStyles, Placeholder, Row, Screen, type Text } from "@/ui";

const useStyles = makeStyles((t) => ({ list: { gap: t.space.sm }, section: { gap: t.space.sm } }));

type RowRef = RefObject<ComponentRef<typeof Row> | null>;

/** The sectioned Admin root, H3: League(s), then Organizations; each alphabetical, an empty section hidden. */
function AdminList({
  leagues,
  orgs,
  root,
}: {
  leagues: ReturnType<typeof useAdminLeagues>;
  orgs: ReturnType<typeof useAdminOrgs>;
  root: boolean;
}) {
  const styles = useStyles();
  const router = useRouter();
  const titleRef = useRef<ComponentRef<typeof Text>>(null);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const rows = useRef(new Map<string, RowRef>());
  useFocusWhenReady(titleRef, true);
  useScrollToTop(scrollRef);
  // Back focuses the row that opened the page being left (FR-009); the title when that row is gone.
  const rememberOpener = useReturnFocus(titleRef as RefObject<unknown>);
  const rowRef = (id: string): RowRef => {
    let ref = rows.current.get(id);
    if (!ref) {
      ref = createRef();
      rows.current.set(id, ref);
    }
    return ref;
  };

  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
  const leagueList: readonly LeagueSummary[] = [...(leagues.data?.leagues ?? [])].sort(byName);
  const orgList: readonly OrgSummary[] = [...(orgs.data?.orgs ?? [])].sort(byName);
  const total = leagueList.length + orgList.length;
  const failed = leagues.isError || orgs.isError;
  return (
    <Screen scroll scrollRef={scrollRef}>
      {root ? <StatusBarSpacer /> : null}
      <Heading ref={titleRef} level="display" testID="admin-orgs-title">
        Admin
      </Heading>
      {/* One banner for both lists: Retry asks for whichever failed. */}
      {failed ? (
        <LoadError
          error={leagues.isError ? leagues.error : orgs.error}
          onRetry={() => {
            if (leagues.isError) void leagues.refetch();
            if (orgs.isError) void orgs.refetch();
          }}
        />
      ) : null}
      {!failed && total === 0 ? (
        <EmptyState testID="admin-orgs-empty" title="You’re not an admin of any organization." />
      ) : null}
      {leagueList.length > 0 ? (
        <View style={styles.section}>
          <Heading level="heading" testID="admin-leagues-heading">
            {leagueList.length === 1 ? "League" : "Leagues"}
          </Heading>
          <View testID="admin-league-list" style={styles.list}>
            {leagueList.map((l) => {
              const ref = rowRef(l.id);
              return (
                <Row
                  key={l.id}
                  ref={ref}
                  testID="admin-league-row"
                  title={l.name}
                  subtitle={LEAGUE.rowSecondLine(l.roleLabels, l.memberOrgCount)}
                  onPress={() => {
                    rememberOpener(ref as RefObject<unknown>);
                    router.push({
                      pathname: "/(tabs)/admin/league/[leagueId]",
                      params: { leagueId: l.id },
                    });
                  }}
                />
              );
            })}
          </View>
        </View>
      ) : null}
      {orgList.length > 0 ? (
        <View style={styles.section}>
          <Heading level="heading" testID="admin-orgs-heading">
            Organizations
          </Heading>
          <View testID="admin-org-list" style={styles.list}>
            {orgList.map((o) => {
              const ref = rowRef(o.id);
              return (
                <Row
                  key={o.id}
                  ref={ref}
                  testID="admin-org-row"
                  title={o.name}
                  {...(o.league ? { subtitle: o.league.name } : {})}
                  onPress={() => {
                    rememberOpener(ref as RefObject<unknown>);
                    router.push({ pathname: "/(tabs)/admin/[orgId]", params: { orgId: o.id } });
                  }}
                />
              );
            })}
          </View>
        </View>
      ) : null}
    </Screen>
  );
}

/**
 * Admin root (after the MFA gate), H3. Waits for both lists before drawing anything, so a single org's page never
 * flashes before a league arrives (R6). Exactly one league or org in total: that page is the root (focus: its name);
 * otherwise the sectioned list (focus: the title). `root` is false when it is a pushed page (`admin/orgs`), which has a native header and so
 * no status-bar spacer. Switching between the two never touches the navigation stack.
 */
export function AdminRoot({ root = true }: { root?: boolean }) {
  const leagues = useAdminLeagues();
  const orgs = useAdminOrgs();
  useRefreshOnFocus(leagues.refetch);
  useRefreshOnFocus(orgs.refetch);
  if (leagues.isPending || orgs.isPending) {
    return (
      <Screen>
        {root ? <StatusBarSpacer /> : null}
        <Placeholder />
      </Screen>
    );
  }
  const leagueList = leagues.data?.leagues ?? [];
  const orgList = orgs.data?.orgs ?? [];
  if (!leagues.isError && !orgs.isError && leagueList.length + orgList.length === 1) {
    const league = leagueList[0];
    if (league) return <LeaguePage leagueId={league.id} root={root} />;
    const org = orgList[0];
    if (org) return <OrgPage orgId={org.id} root={root} />;
  }
  return <AdminList leagues={leagues} orgs={orgs} root={root} />;
}
