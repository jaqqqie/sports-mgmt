import type { TeamStaffEntry } from "@sm/contracts";
import { divisionLimitsLine } from "@sm/domain";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, type RefObject, useRef, useState } from "react";
import { View } from "react-native";
import { focusNode, useFocusWhenReady, useReturnFocus } from "@/a11y/focus";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { InviteRowActions, type SheetInvite } from "@/features/admin/InviteRowActions";
import { TeamChatRow } from "@/features/chat/TeamChatRow";
import { LoadError } from "@/features/common/errors";
import { RosterCard } from "@/features/rosters/RosterCard";
import { ScheduleCard } from "@/features/schedules/ScheduleCard";
import { useSeason } from "@/features/seasons/useSeasonQueries";
import { findTeam, useTeamVanished } from "@/features/teams/teamLookup";
import { DIVISION_PAGE, TEAM_VIEW } from "@/features/teams/wording";
import { Button, Heading, Screen, Text } from "@/ui";
import { CoachSheet } from "./CoachSheet";
import { entryId, orderStaff, StaffCard } from "./StaffCard";
import { useTeamNotice } from "./teamNotice";
import { useRoles } from "./useRoles";
import { useStaffCache } from "./useStaff";
import { TEAM_PAGE } from "./wording";

type Holder = { current: unknown };
const BASE = "/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]";

/**
 * The admin team page (K1, FR-016), between the division page and Edit team: the name as the heading, the division's
 * range and limit, the season, one card per team-scoped role (the Coaches card: head, then assistants by name, then
 * pending invites; Add a coach with FR-011's limit), the Schedule card (011), the Team chat row (012: absent when the chat can't be read), the Roster card (010) and Edit team. A team of an
 * archived season, or an archived team, is read-only: nothing adds, and rows open no sheet (SI-14).
 * Focus: the heading on open; on return, the card heading of the role that opened the picker, or Edit team when that
 * opened the view above. A write in the picker or sheet posts its line (`postTeamNotice`), shown in `team-page-notice`.
 * A team removed meanwhile is "This team was removed." (005's `useTeamVanished`), then `back()` to the division page.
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

  const headingRef = useRef<ComponentRef<typeof Heading>>(null);
  const noticeRef = useRef<ComponentRef<typeof Text>>(null);
  const editRef = useRef<ComponentRef<typeof Button>>(null);
  const rosterHeadingRef = useRef<ComponentRef<typeof Heading>>(null);
  const headings = useRef(new Map<string, Holder>());
  const adds = useRef(new Map<string, Holder>());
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
  useTeamVanished({
    loaded: s !== undefined,
    present: team !== undefined,
    divisionStillThere: s?.divisions.some((d) => d.id === divisionId) ?? true,
    orgId,
    seasonId,
    divisionId,
    to: "back",
  });

  // The Coaches card heading is where focus lands after the picker or a sheet write (a row may be gone).
  const fallback = useRef<Holder>({
    get current() {
      return noticeRef.current ?? [...headings.current.values()].find((h) => h.current)?.current;
    },
  });
  const remember = useReturnFocus(fallback.current as RefObject<unknown>);

  // Edit team (and what it reaches) needs one of the team's own edit rights: office staff read the page and have none (007 FR-005).
  // An archived team's only right is restore, and Restore lives on the view Edit team opens (005 FR-004).
  const editable =
    s !== undefined &&
    s.archived === null &&
    (team?.can.edit === true ||
      team?.can.archive === true ||
      team?.can.delete === true ||
      team?.can.restore === true);
  const manage = team?.can.addStaff === true;
  const staff = team?.staff ?? null;
  const cards =
    staff === null
      ? []
      : roles
          .filter((r) => r.scope === "team")
          .map((r) => ({ role: r, entries: orderStaff(staff.filter((e) => e.roleKey === r.key)) }))
          .filter(({ role, entries }) => (role.invitable && !role.retired) || entries.length > 0);

  const sheetEntry = sheetId
    ? staff?.find((e) => e.kind === "member" && e.assignmentId === sheetId)
    : undefined;
  const sheetRole = sheetEntry ? roles.find((r) => r.key === sheetEntry.roleKey) : undefined;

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
    <Screen scroll>
      <Stack.Screen options={{ title: team?.name ?? "" }} />
      {season.isError ? (
        <View testID="team-page-error">
          <LoadError error={season.error} onRetry={() => void season.refetch()} />
        </View>
      ) : null}
      {s && team ? (
        <>
          <Heading ref={headingRef} testID="team-page-heading">
            {team.name}
          </Heading>
          {division ? (
            <Text testID="team-page-division">
              {team.archived
                ? TEAM_VIEW.archivedLine(division.name, team.archived.at)
                : `${division.name} · ${divisionLimitsLine(division)}`}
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
          {cards.map(({ role, entries }) => (
            <StaffCard
              key={role.key}
              role={role}
              entries={entries}
              maxPerTeam={s.limits.maxStaffPerTeam}
              canAdd={manage && !role.retired}
              headingRef={(n) => {
                holder(headings, role.key).current = n;
              }}
              addRef={(n) => {
                holder(adds, role.key).current = n;
              }}
              rowRef={(e) => (n) => {
                holder(rows, entryId(e)).current = n;
              }}
              onAdd={() => {
                remember(holder(headings, role.key) as RefObject<unknown>);
                router.push({
                  pathname: `${BASE}/add-staff`,
                  params: {
                    orgId,
                    seasonId,
                    divisionId,
                    teamId,
                    roleKey: role.key,
                    origin: "team",
                  },
                });
              }}
              {...(manage ? { onOpen: openEntry } : {})}
            />
          ))}
          <ScheduleCard
            scope={{ kind: "admin", orgId, seasonId, divisionId, teamId }}
            remember={remember}
          />
          <TeamChatRow
            orgId={orgId}
            seasonId={seasonId}
            divisionId={divisionId}
            teamId={teamId}
            remember={remember}
          />
          <RosterCard
            orgId={orgId}
            seasonId={seasonId}
            divisionId={team.divisionId}
            teamId={teamId}
            teamName={team.name}
            headingRef={rosterHeadingRef}
            remember={remember}
          />
          {editable ? (
            <Button
              ref={editRef}
              variant="secondary"
              label={TEAM_PAGE.edit}
              testID="team-page-edit"
              onPress={() => {
                remember(editRef);
                router.push({
                  pathname: `${BASE}/edit`,
                  params: { orgId, seasonId, divisionId, teamId },
                });
              }}
            />
          ) : null}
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
