import { divisionLimitsLine } from "@sm/domain";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, type RefObject, useRef } from "react";
import { useFocusWhenReady, useReturnFocus } from "@/a11y/focus";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { LoadError } from "@/features/common/errors";
import { NoTeamCard } from "@/features/rosters/NoTeamCard";
import { useDivisionRoster } from "@/features/rosters/useDivisionRoster";
import { playersLabel } from "@/features/rosters/wording";
import { placesLine } from "@/features/waitlist/wording";
import { Button, Card, EmptyState, Heading, Placeholder, Row, Screen, Text } from "@/ui";
import { useDivisionNotice } from "./divisionNotice";
import { RemoveDivision } from "./RemoveDivision";
import { useDivision } from "./useDivision";
import { DIVISION_PAGE } from "./wording";

type Holder = { current: unknown };
const BASE = "/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]" as const;

/**
 * The division page (US1-2/3/5, US3, FR-002, FR-005, SI-8): the name heading, limits line, season line, the
 * Teams card (active teams in API order with their player counts (010), each row opens the team page, Add a team or the 20-team limit text), "Archived teams (N)", Edit
 * division and Remove division. An archived season is read-only: rows and the archived list still open.
 * Focus: the heading on open; on return, the control that opened the view above (`useReturnFocus`), or the
 * notice ("Moved ...") when one is showing, else the Teams heading. `useDivision` handles a removed division.
 */
export function DivisionPage({
  orgId,
  seasonId,
  divisionId,
}: {
  orgId: string;
  seasonId: string;
  divisionId: string;
}) {
  const router = useRouter();
  const { query, season, division, leaving } = useDivision(orgId, seasonId, divisionId);
  const notice = useDivisionNotice(divisionId);
  const headingRef = useRef<ComponentRef<typeof Heading>>(null);
  const teamsHeadingRef = useRef<ComponentRef<typeof Heading>>(null);
  const noticeRef = useRef<ComponentRef<typeof Text>>(null);
  const addRef = useRef<ComponentRef<typeof Button>>(null);
  const editRef = useRef<ComponentRef<typeof Button>>(null);
  const archivedRef = useRef<ComponentRef<typeof Row>>(null);
  const rowRefs = useRef(new Map<string, Holder>());
  useFocusWhenReady(headingRef, division !== undefined);
  useRefreshOnFocus(query.refetch);
  // 010: every count on this page is the division roster's (one source per view); a 404 (no registrations.read) leaves none.
  const roster = useDivisionRoster(orgId, seasonId, divisionId, division !== undefined);

  // A notice, when showing, takes the focus; otherwise the Teams card heading.
  const fallback = useRef<Holder>({
    get current() {
      return noticeRef.current ?? teamsHeadingRef.current;
    },
  });
  const remember = useReturnFocus(fallback.current as RefObject<unknown>);
  const open = (opener: Holder, go: () => void) => {
    // The notice wins over the opener: after a move the notice is what changed.
    remember({
      get current() {
        return noticeRef.current ? null : opener.current;
      },
    } as RefObject<unknown>);
    go();
  };
  const rowRef = (id: string): Holder => {
    let h = rowRefs.current.get(id);
    if (!h) {
      h = { current: null };
      rowRefs.current.set(id, h);
    }
    return h;
  };

  const params = { orgId, seasonId, divisionId };
  const archived = season?.archived ?? null;
  const teams = division?.teams.filter((t) => t.archived === null) ?? [];
  const countOf = (teamId: string): { subtitle?: string } => {
    const n = roster.data?.teams.find((t) => t.id === teamId)?.playerCount;
    return n === undefined ? {} : { subtitle: playersLabel(n) };
  };
  return (
    <Screen scroll>
      <Stack.Screen options={{ title: division?.name ?? "Division" }} />
      {query.isError ? (
        <LoadError error={query.error} onRetry={() => void query.refetch()} />
      ) : null}
      {query.isPending ? <Placeholder /> : null}
      {season && division ? (
        <>
          <Heading ref={headingRef} testID="division-page-heading">
            {division.name}
          </Heading>
          <Text testID="division-page-limits">{divisionLimitsLine(division)}</Text>
          <Text tone="muted" testID="division-page-season">
            {DIVISION_PAGE.seasonLine(season.name, division.basis, season.ageAsOf)}
          </Text>
          {placesLine(division) ? (
            <Text testID="division-page-places">{placesLine(division)}</Text>
          ) : null}
          {notice ? (
            <Text ref={noticeRef} testID="division-page-notice">
              {notice}
            </Text>
          ) : null}
          <Card testID="division-teams-card">
            <Heading ref={teamsHeadingRef} level="heading" testID="division-teams-heading">
              {DIVISION_PAGE.teams}
            </Heading>
            {teams.length === 0 ? (
              <EmptyState
                testID="division-teams-empty"
                title={DIVISION_PAGE.noTeams}
                {...(!archived && division.can.addTeam
                  ? { body: "Add a team to start this division's roster." }
                  : {})}
              />
            ) : (
              teams.map((t) => {
                const h = rowRef(t.id);
                return (
                  <Row
                    key={t.id}
                    ref={(n) => {
                      h.current = n;
                    }}
                    testID="division-team-row"
                    chevron={false}
                    title={t.name}
                    {...countOf(t.id)}
                    onPress={() =>
                      open(h, () =>
                        router.push({
                          pathname: `${BASE}/teams/[teamId]`,
                          params: { ...params, teamId: t.id },
                        }),
                      )
                    }
                  />
                );
              })
            )}
            {archived ? null : division.can.addTeam ? (
              <Button
                ref={addRef}
                label={DIVISION_PAGE.addTeam}
                testID="division-add-team"
                onPress={() =>
                  open(addRef, () => router.push({ pathname: `${BASE}/teams/new`, params }))
                }
              />
            ) : (
              <Text tone="muted" testID="division-team-limit">
                {DIVISION_PAGE.teamLimit}
              </Text>
            )}
            {division.archivedTeamCount > 0 ? (
              <Row
                ref={archivedRef}
                testID="division-archived-teams-row"
                title={DIVISION_PAGE.archivedRow(division.archivedTeamCount)}
                onPress={() =>
                  open(archivedRef, () =>
                    router.push({ pathname: `${BASE}/teams/archived`, params }),
                  )
                }
              />
            ) : null}
          </Card>
          <NoTeamCard
            orgId={orgId}
            seasonId={seasonId}
            divisionId={divisionId}
            teamsHeadingRef={teamsHeadingRef}
          />
          {division.can.edit || division.can.remove ? (
            <>
              {division.can.edit ? (
                <Button
                  ref={editRef}
                  variant="secondary"
                  label={DIVISION_PAGE.edit}
                  testID="division-edit"
                  onPress={() =>
                    open(editRef, () => router.push({ pathname: `${BASE}/edit`, params }))
                  }
                />
              ) : null}
              {division.can.remove ? (
                <RemoveDivision
                  orgId={orgId}
                  season={season}
                  division={division}
                  leaving={leaving}
                />
              ) : null}
            </>
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}
