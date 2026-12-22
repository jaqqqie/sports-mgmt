import type { TeamStaffEntry } from "@sm/contracts";
import { divisionLimitsLine } from "@sm/domain";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, type RefObject, useEffect, useRef, useState } from "react";
import { type ScrollView, View } from "react-native";
import { focusNode, useFocusWhenReady, useReturnFocus } from "@/a11y/focus";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { InviteRowActions, type SheetInvite } from "@/features/admin/InviteRowActions";
import { LoadError } from "@/features/common/errors";
import { RosterCard } from "@/features/rosters/RosterCard";
import { useTeamSchedule } from "@/features/schedules/useTeamSchedule";
import { useSeason } from "@/features/seasons/useSeasonQueries";
import { TeamSettings } from "@/features/teams/TeamSettings";
import { TeamProblems } from "@/features/teams/TeamSheets";
import { findTeam, useTeamVanished } from "@/features/teams/teamLookup";
import { staffingOver, teamNeed } from "@/features/teams/teamRules";
import { useTeamActions } from "@/features/teams/useTeamActions";
import { DIVISION_PAGE } from "@/features/teams/wording";
import { Heading, Placeholder, Screen, Text } from "@/ui";
import { CoachSheet } from "./CoachSheet";
import { entryId, orderStaff, StaffCard } from "./StaffCard";
import { TeamLinks } from "./TeamLinks";
import { TeamStatus } from "./TeamStatus";
import { useTeamNotice } from "./teamNotice";
import { useRoles } from "./useRoles";
import { useStaffCache } from "./useStaff";
import { TEAM_PAGE } from "./wording";

type Holder = { current: unknown };
const BASE = "/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]";

/**
 * The admin team page (K1, FR-016; the look of 040, H-5): the name as the heading, the division's range and limit, the season; the dark
 * card with what the team still needs (`TeamStatus`); one section per team-scoped role (coaches: head, then assistants by name, then
 * pending invites; Add a coach with FR-011's limit); the players (010); the schedule (011) and team chat (012) rows; and the team's
 * settings (`TeamSettings`). A team of an archived season, or an archived team, is read-only: nothing adds, and rows open no sheet (SI-14).
 * Focus: the heading on open; on return, the heading or row that opened the page above. A write in the picker or a sheet posts its line
 * (`postTeamNotice`), shown in `team-page-notice`; after a move, archive or restore the page scrolls up to it.
 * A team removed meanwhile is "This team was removed." (005's `useTeamVanished`), then `back()` to the page it was opened from.
 */
export function TeamPage({
  orgId,
  seasonId,
  divisionId,
  teamId,
}: {
  orgId: string;
  seasonId: string;
  divisionId: string;
  teamId: string;
}) {
  const router = useRouter();
  const season = useSeason(orgId, seasonId);
  const { roles } = useRoles();
  const cache = useStaffCache(orgId);
  const notice = useTeamNotice(teamId);
  const s = season.data;
  const team = s ? findTeam(s, teamId) : undefined;
  const division = s?.divisions.find((d) => d.id === team?.divisionId);

  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const headingRef = useRef<ComponentRef<typeof Heading>>(null);
  const noticeRef = useRef<ComponentRef<typeof Text>>(null);
  const rosterHeadingRef = useRef<ComponentRef<typeof Heading>>(null);
  const headings = useRef(new Map<string, Holder>());
  const rows = useRef(new Map<string, Holder>());
  const holder = (map: RefObject<Map<string, Holder>>, id: string): Holder => {
    let h = map.current.get(id);
    if (!h) {
      h = { current: null };
      map.current.set(id, h);
    }
    return h;
  };
  const [sheetId, setSheetId] = useState<string | null>(null);
  const [invite, setInvite] = useState<SheetInvite | null>(null);

  useFocusWhenReady(headingRef, team !== undefined);
  useRefreshOnFocus(season.refetch);
  /** This page's own delete is taking the team away. */
  const leaving = useRef(false);
  useTeamVanished({
    loaded: s !== undefined,
    present: team !== undefined,
    divisionStillThere: s?.divisions.some((d) => d.id === divisionId) ?? true,
    orgId,
    seasonId,
    divisionId,
    leaving,
    to: "back",
  });

  const scope = { kind: "admin", orgId, seasonId, divisionId, teamId } as const;
  const schedule = useTeamSchedule(scope, false);
  useRefreshOnFocus(schedule.refetch);

  const [changes, setChanges] = useState(0);
  const actions = useTeamActions({
    orgId,
    seasonId,
    divisionId,
    season: s,
    team,
    leaving,
    onChanged: () => setChanges((n) => n + 1),
  });
  useEffect(() => {
    if (changes === 0) return;
    scrollRef.current?.scrollTo({ y: 0, animated: false });
    focusNode(noticeRef.current ?? headingRef.current);
  }, [changes]);

  // The Coaches heading is where focus lands after the picker or a sheet write (a row may be gone).
  const fallback = useRef<Holder>({
    get current() {
      return noticeRef.current ?? [...headings.current.values()].find((h) => h.current)?.current;
    },
  });
  const remember = useReturnFocus(fallback.current as RefObject<unknown>);

  const manage = team?.can.addStaff === true;
  const staff = team?.staff ?? null;
  const teamRoles = roles.filter((r) => r.scope === "team");
  /** The role a team needs, as on the Season and Teams tabs. */
  const needed = teamRoles.find((r) => !r.isAdmin && !r.retired);
  const need = s && team ? teamNeed(s, team, needed) : null;
  const cards =
    staff === null
      ? []
      : teamRoles
          .map((r) => ({ role: r, entries: orderStaff(staff.filter((e) => e.roleKey === r.key)) }))
          .filter(({ role, entries }) => (role.invitable && !role.retired) || entries.length > 0);

  const sheetEntry = sheetId
    ? staff?.find((e) => e.kind === "member" && e.assignmentId === sheetId)
    : undefined;
  const sheetRole = sheetEntry ? roles.find((r) => r.key === sheetEntry.roleKey) : undefined;
  const staffRole = roles.find((r) => r.key === staff?.[0]?.roleKey);

  const addStaff = (roleKey: string) => {
    remember(holder(headings, roleKey) as RefObject<unknown>);
    router.push({
      pathname: `${BASE}/add-staff`,
      params: { orgId, seasonId, divisionId, teamId, roleKey, origin: "team" },
    });
  };
  const openEntry = (e: TeamStaffEntry) => {
    if (e.kind === "member") setSheetId(e.assignmentId);
    else {
      setInvite({
        inviteId: e.inviteId,
        inviteeName: e.inviteeName,
        status: e.status,
        expiresAt: e.expiresAt,
        // The team's staff list does not carry who invited, so the sheet leaves the inviter out.
      });
    }
  };

  return (
    <Screen scroll scrollRef={scrollRef}>
      <Stack.Screen options={{ title: team?.name ?? "" }} />
      {season.isError ? (
        <View testID="team-page-error">
          <LoadError error={season.error} onRetry={() => void season.refetch()} />
        </View>
      ) : null}
      {season.isPending ? <Placeholder /> : null}
      {s && team ? (
        <>
          <Heading ref={headingRef} testID="team-page-heading">
            {team.name}
          </Heading>
          {division ? (
            <Text testID="team-page-division">
              {`${division.name} · ${divisionLimitsLine(division)}`}
            </Text>
          ) : null}
          <Text tone="muted" testID="team-page-season">
            {division ? DIVISION_PAGE.seasonLine(s.name, division.basis, s.ageAsOf) : s.name}
          </Text>
          {notice ? (
            <Text ref={noticeRef} testID="team-page-notice">
              {notice}
            </Text>
          ) : null}
          <TeamStatus
            team={team}
            need={need}
            role={needed}
            maxPerTeam={s.limits.maxStaffPerTeam}
            events={schedule.data?.counts.toCome}
            onAdd={addStaff}
            onOpenInvite={openEntry}
            restoring={actions.saving && actions.op === "restore"}
            onRestore={team.can.restore && s.archived === null ? actions.restore : undefined}
          />
          {actions.op === "restore" ? <TeamProblems actions={actions} /> : null}
          {cards.map(({ role, entries }) => (
            <StaffCard
              key={role.key}
              role={role}
              entries={entries}
              maxPerTeam={s.limits.maxStaffPerTeam}
              canAdd={manage && !role.retired}
              needed={need?.need === "staff" && role.key === needed?.key}
              headingRef={(n) => {
                holder(headings, role.key).current = n;
              }}
              rowRef={(e) => (n) => {
                holder(rows, entryId(e)).current = n;
              }}
              onAdd={() => addStaff(role.key)}
              {...(manage ? { onOpen: openEntry } : {})}
            />
          ))}
          <RosterCard
            orgId={orgId}
            seasonId={seasonId}
            divisionId={team.divisionId}
            teamId={teamId}
            teamName={team.name}
            over={team.archived !== null || staffingOver(s)}
            headingRef={rosterHeadingRef}
            remember={remember}
          />
          <TeamLinks scope={scope} schedule={schedule} remember={remember} />
          <TeamSettings
            season={s}
            team={team}
            counts={schedule.data?.counts}
            staffPlural={staffRole?.pluralLabel ?? TEAM_PAGE.staffWord}
            actions={actions}
          />
          {sheetEntry && sheetEntry.kind === "member" ? (
            <CoachSheet
              orgId={orgId}
              seasonId={seasonId}
              team={team}
              entry={sheetEntry}
              role={sheetRole}
              onClose={(how) => {
                const rowHolder = holder(rows, sheetEntry.assignmentId);
                const roleHeading = holder(headings, sheetEntry.roleKey);
                setSheetId(null);
                // A write may have removed the row: focus the card heading; a plain dismiss returns to the row.
                focusNode(how === "dismissed" ? rowHolder.current : roleHeading.current);
              }}
              onSeeAll={() => {
                remember(holder(rows, sheetEntry.assignmentId) as RefObject<unknown>);
                setSheetId(null);
                router.push({
                  pathname: "/(tabs)/admin/[orgId]/staff/[adultId]",
                  params: { orgId, adultId: sheetEntry.adultId, origin: "team", teamId },
                });
              }}
            />
          ) : null}
          <InviteRowActions
            orgId={orgId}
            invite={invite}
            onClose={() => {
              setInvite(null);
              void cache.inviteChanged(seasonId);
            }}
          />
        </>
      ) : null}
    </Screen>
  );
}
