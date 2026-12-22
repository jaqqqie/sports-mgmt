import type { Division, Team } from "@sm/contracts";
import { compareDivisions } from "@sm/domain";
import { Stack, useRouter, useScrollToTop } from "expo-router";
import { type ComponentRef, useRef } from "react";
import type { ScrollView } from "react-native";
import { useFocusWhenReady } from "@/a11y/focus";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { LoadError } from "@/features/common/errors";
import { useOpeners } from "@/features/home/useOpeners";
import { type Href, to } from "@/features/manage/nav";
import { useSeason } from "@/features/seasons/useSeasonQueries";
import { useRoles } from "@/features/staff/useRoles";
import { Button, Card, EmptyState, Heading, Placeholder, Row, Screen, Text } from "@/ui";
import { AdminHeader } from "./AdminHeader";
import { useTabPage } from "./tabPage";
import { useFollowRoute } from "./useFollowRoute";
import { TEAMS } from "./wording";

/** Admin mode's Teams tab (038 A6): the season's teams by division, each with who coaches it. Rows open today's team and division pages. */
export function TeamsPage({ orgId, seasonId }: { orgId: string; seasonId: string }) {
  useFollowRoute(orgId, seasonId);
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

  /** "Dana Ortega · 12 players", "No coach". What the role can't read is left out. */
  const line = (t: Team): string => {
    const held = t.staff?.filter((e) => e.roleKey === role?.key);
    const who =
      held === undefined || role === undefined
        ? null
        : held.length === 0
          ? TEAMS.noCoach(role.label)
          : held
              .map((e) => (e.kind === "member" ? `${e.firstName} ${e.lastName}` : e.inviteeName))
              .join(", ");
    return [who, t.playerCount === null ? null : TEAMS.players(t.playerCount)]
      .filter((p) => p !== null)
      .join(" · ");
  };
  const s = season.data;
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
        return (
          <Card key={d.id}>
            <Row
              ref={refFor(d.id)}
              testID={`admin-division-${d.id}`}
              title={d.name}
              onPress={() => open(d.id, to.division(orgId, seasonId, d.id))}
            />
            {teams.length === 0 ? <Text tone="muted">{TEAMS.none}</Text> : null}
            {teams.map((t) => {
              const subtitle = line(t);
              return (
                <Row
                  key={t.id}
                  ref={refFor(t.id)}
                  testID={`admin-team-${t.id}`}
                  title={t.name}
                  {...(subtitle ? { subtitle } : {})}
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
          </Card>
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
