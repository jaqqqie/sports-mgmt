import type { Division, Team } from "@sm/contracts";
import { compareDivisions, divisionSummary } from "@sm/domain";
import { Stack, useRouter, useScrollToTop } from "expo-router";
import { type ComponentRef, useRef } from "react";
import { type ScrollView, View } from "react-native";
import { useFocusWhenReady } from "@/a11y/focus";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { LoadError } from "@/features/common/errors";
import { useOpeners } from "@/features/home/useOpeners";
import { type Href, to } from "@/features/manage/nav";
import { useSeason } from "@/features/seasons/useSeasonQueries";
import { orderStaff } from "@/features/staff/StaffCard";
import { useRoles } from "@/features/staff/useRoles";
import { staffingOver, teamNeed } from "@/features/teams/teamRules";
import {
  Button,
  EmptyState,
  Heading,
  Icon,
  ListCard,
  ListRow,
  makeStyles,
  Placeholder,
  Screen,
  Tappable,
  Text,
} from "@/ui";
import { AdminHeader } from "./AdminHeader";
import { useTabPage } from "./tabPage";
import { useFollowRoute } from "./useFollowRoute";
import { TEAMS } from "./wording";

const useStyles = makeStyles((t) => ({
  group: { gap: t.space.sm },
  head: {
    minHeight: t.size.minTapTarget,
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: t.space.sm,
    paddingHorizontal: t.space.xs,
  },
  name: { flex: 1 },
}));

/**
 * Admin mode's Teams tab (038 A6; the look of 040): the season's teams by division, each with its players and who coaches it. A team with no
 * coach, or no head coach, says so with the warning triangle, unless the season is over. Rows open the team page, a division's name its page.
 */
export function TeamsPage({ orgId, seasonId }: { orgId: string; seasonId: string }) {
  useFollowRoute(orgId, seasonId);
  const styles = useStyles();
  const router = useRouter();
  const tab = useTabPage() !== null;
  const season = useSeason(orgId, seasonId);
  useRefreshOnFocus(season.refetch);
  const { roles } = useRoles();
  const role = roles.find((r) => !r.isAdmin && !r.retired && r.scope === "team");
  const headingRef = useRef<ComponentRef<typeof Heading>>(null);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  useFocusWhenReady(headingRef, season.isSuccess);
  useScrollToTop(scrollRef);
  const { refFor, opened } = useOpeners(headingRef);
  const open = (id: string, href: Href) => {
    opened(id);
    router.push(href as never);
  };

  const s = season.data;
  const over = s === undefined || staffingOver(s);
  /** "2 players · Ray Dawson (head), Kendra Price". What the role can't read is left out. */
  const line = (t: Team): string => {
    const held = role ? t.staff?.filter((e) => e.roleKey === role.key) : undefined;
    const who = orderStaff(held ?? [])
      .map((e) =>
        e.kind === "member"
          ? TEAMS.coach(`${e.firstName} ${e.lastName}`, e.position === "head")
          : TEAMS.invited(e.inviteeName),
      )
      .join(", ");
    return [t.playerCount === null ? null : TEAMS.players(t.playerCount), who]
      .filter(Boolean)
      .join(" · ");
  };
  const warning = (t: Team): string | null => {
    const need = s ? teamNeed(s, t, role)?.need : undefined;
    if (!role || (need !== "staff" && need !== "head")) return null;
    return TEAMS.noCoach(need === "staff" ? role.label : (role.positions?.head ?? role.label));
  };
  const divisions: Division[] = s ? [...s.divisions].sort(compareDivisions) : [];
  return (
    <Screen scroll scrollRef={scrollRef} headerless={tab} testID="admin-teams">
      <Stack.Screen options={{ title: TEAMS.title }} />
      {tab ? <AdminHeader pageSeason={season.data?.name} /> : null}
      <Heading ref={headingRef} level="display">
        {TEAMS.title}
      </Heading>
      {season.isError ? (
        <LoadError error={season.error} onRetry={() => void season.refetch()} />
      ) : null}
      {season.isPending ? <Placeholder /> : null}
      {s && divisions.length === 0 ? (
        <EmptyState
          testID="admin-teams-empty"
          title={TEAMS.noDivisions}
          {...(s.can.addDivision ? { body: TEAMS.noDivisionsBody } : {})}
        />
      ) : null}
      {divisions.map((d) => {
        const teams = d.teams.filter((t) => t.archived === null);
        const summary = divisionSummary(d, s?.ageAsOf ?? "");
        return (
          <View key={d.id} style={styles.group}>
            <Tappable
              ref={refFor(d.id)}
              testID={`admin-division-${d.id}`}
              label={`${d.name}, ${summary}`}
              onPress={() => open(d.id, to.division(orgId, seasonId, d.id))}
            >
              <View style={styles.head}>
                <View style={styles.name}>
                  <Text variant="heading">{d.name}</Text>
                  <Text variant="caption" tone="muted">
                    {summary}
                  </Text>
                </View>
                <Icon name="chevron" tone="muted" />
              </View>
            </Tappable>
            <ListCard>
              {teams.length === 0 ? (
                <ListRow
                  title={TEAMS.none}
                  testID={`admin-division-empty-${d.id}`}
                  {...(over ? null : { icon: "changed" as const, attention: true })}
                />
              ) : null}
              {teams.map((t) => {
                const missing = warning(t);
                return (
                  <ListRow
                    key={t.id}
                    ref={refFor(t.id)}
                    testID={`admin-team-${t.id}`}
                    title={t.name}
                    details={[line(t)]}
                    warning={missing}
                    attention={missing !== null}
                    onPress={() =>
                      open(
                        t.id,
                        to.result({
                          kind: "adminTeam",
                          orgId,
                          seasonId,
                          divisionId: d.id,
                          teamId: t.id,
                        }),
                      )
                    }
                  />
                );
              })}
            </ListCard>
          </View>
        );
      })}
      {s?.can.addDivision && s.archived === null ? (
        <Button
          ref={refFor("add")}
          variant="secondary"
          label={TEAMS.addDivision}
          testID="admin-add-division"
          onPress={() => open("add", to.newDivision(orgId, seasonId))}
        />
      ) : null}
    </Screen>
  );
}
