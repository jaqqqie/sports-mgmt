import type {
  RoleDefinition,
  SeasonDetail,
  StaffInviteRow,
  StaffPage as StaffPageData,
  StaffPerson,
  Team,
} from "@sm/contracts";
import { compareDivisions } from "@sm/domain";
import { useQueryClient } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import {
  type ComponentRef,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react";
import { View } from "react-native";
import { useFocusWhenReady, useReturnFocus } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { InviteRowActions } from "@/features/admin/InviteRowActions";
import { LoadError } from "@/features/common/errors";
import { useSeason } from "@/features/seasons/useSeasonQueries";
import {
  Button,
  Card,
  Heading,
  makeStyles,
  Placeholder,
  RadioGroup,
  RadioOption,
  Row,
  Screen,
  Text,
} from "@/ui";
import { useStaffNotice } from "./staffNotice";
import { useRoles } from "./useRoles";
import { useStaffPage } from "./useStaff";
import {
  officeRowText,
  personTeamsLine,
  positionLabel,
  STAFF,
  TEAM_PAGE,
  teamRowSuffix,
  teamsWithout,
} from "./wording";

type Holder = { current: unknown };
type Mode = "role" | "team";

const useStyles = makeStyles((t) => ({ team: { gap: t.space.sm } }));

const ORG = "/(tabs)/admin/[orgId]";
const TEAM_BASE = `${ORG}/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]` as const;

const lower = (s: string): string => s.toLowerCase();
/** Shown under a role heading when nobody holds it yet (it is offered, so the section stays). */
const noneYet = (plural: string): string => `No ${lower(plural)} yet`;

/**
 * The Staff page (006 US4, FR-013, FR-015): heading (focus), the season choice, By role / By team, Invite staff.
 * Everything role-shaped comes from the role definitions and the people's own data (FR-003): a section per non-admin
 * role that is held or offered, the gaps card for the first team role (SI-17), each team with its staff or "No coach"
 * and Add. A person row opens their page; an invite row opens 002's invite sheet.
 * On return, focus goes to the row or button that opened the view above, else the notice, else the heading.
 */
export function StaffPage({
  orgId,
  tab,
  initialView = "role",
}: {
  orgId: string;
  /** 038: as admin mode's People tab. It shows the tab's own top row, and the season chosen there instead of its own choice. */
  tab?: { top: ReactNode; seasonId: string | undefined };
  initialView?: Mode;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [ownChoice, setChosen] = useState<string | undefined>(undefined);
  const chosen = tab ? tab.seasonId : ownChoice;
  const [choosing, setChoosing] = useState(false);
  const [view, setView] = useState<Mode>(initialView);
  const [sheetInviteId, setSheetInviteId] = useState<string | null>(null);
  const query = useStaffPage(orgId, chosen);
  const { query: rolesQuery, roles, roleOf } = useRoles();
  const notice = useStaffNotice(orgId);

  // Keep the last page while another season loads, so the controls don't vanish under the admin's finger.
  const last = useRef<StaffPageData | undefined>(undefined);
  if (query.data) last.current = query.data;
  const page = query.data ?? last.current;
  const season = useSeason(orgId, page?.seasonId ?? "");
  const seasonData: SeasonDetail | undefined =
    page?.seasonId && season.data?.id === page.seasonId ? season.data : undefined;

  // 410: the chosen season is gone or archived; ask for the default again.
  useEffect(() => {
    if (chosen === undefined || !isApiError(query.error, "gone")) return;
    setChosen(undefined);
    // Admin mode's choice falls back once the club's season list is read again.
    void queryClient.invalidateQueries({ queryKey: queryKeys.org(orgId), exact: true });
  }, [query.error, chosen, queryClient, orgId]);

  const headingRef = useRef<ComponentRef<typeof Heading>>(null);
  const noticeRef = useRef<ComponentRef<typeof Text>>(null);
  const holders = useRef(new Map<string, Holder>());
  const holder = (id: string): Holder => {
    let h = holders.current.get(id);
    if (!h) {
      h = { current: null };
      holders.current.set(id, h);
    }
    return h;
  };
  const ready = page !== undefined && rolesQuery.isSuccess;
  useFocusWhenReady(headingRef, ready);
  useRefreshOnFocus(query.refetch);
  const fallback = useRef<Holder>({
    get current() {
      return noticeRef.current ?? headingRef.current;
    },
  });
  const remember = useReturnFocus(fallback.current as RefObject<unknown>);
  const open = (opener: Holder, go: () => void) => {
    remember(opener as RefObject<unknown>);
    go();
  };

  const sheetInvite = page?.invites.find((i) => i.inviteId === sheetInviteId) ?? null;
  const openInvite = (i: StaffInviteRow, h: Holder) => {
    remember(h as RefObject<unknown>);
    setSheetInviteId(i.inviteId);
  };

  const teamRoles = roles.filter((r) => !r.isAdmin);
  const primary = roles.find((r) => !r.isAdmin && !r.retired && r.scope === "team");
  const shownSeasonId = chosen ?? page?.seasonId ?? null;
  const shownSeason = page?.seasons.find((s) => s.id === shownSeasonId) ?? null;
  const hasSeasons = page !== undefined && page.seasonId !== null;

  return (
    <Screen scroll headerless={tab !== undefined}>
      <Stack.Screen options={{ title: STAFF.title }} />
      {tab?.top}
      {query.isError && !isApiError(query.error, "gone") && !page ? (
        <LoadError error={query.error} onRetry={() => void query.refetch()} />
      ) : null}
      {(query.isPending && !page) || rolesQuery.isPending ? <Placeholder /> : null}
      {page && rolesQuery.isSuccess ? (
        <>
          <Heading ref={headingRef} level="display" testID="staff-heading">
            {STAFF.title}
          </Heading>
          {notice ? (
            <Text
              ref={noticeRef}
              accessibilityLiveRegion="polite"
              tone="success"
              testID="staff-notice"
            >
              {notice}
            </Text>
          ) : null}
          {page.can.invite ? (
            <Button
              ref={(n) => {
                holder("invite").current = n;
              }}
              label={STAFF.invite}
              testID="staff-invite"
              onPress={() =>
                open(holder("invite"), () =>
                  // The season this page shows: step 1 hands it to step 2, which lists its teams (blocker 18).
                  router.push({
                    pathname: `${ORG}/staff/invite`,
                    params: { orgId, ...(shownSeasonId ? { seasonId: shownSeasonId } : {}) },
                  }),
                )
              }
            />
          ) : null}
          {hasSeasons && shownSeason ? (
            <>
              {tab ? null : (
                <Row
                  testID="staff-season-choice"
                  title={STAFF.season(shownSeason.name)}
                  onPress={() => setChoosing((v) => !v)}
                />
              )}
              {choosing ? (
                <RadioGroup label="Season">
                  {page.seasons.map((s) => (
                    <RadioOption
                      key={s.id}
                      testID="staff-season-option"
                      label={s.name}
                      selected={s.id === shownSeason.id}
                      onPress={() => {
                        setChosen(s.id);
                        setChoosing(false);
                      }}
                    />
                  ))}
                </RadioGroup>
              ) : null}
              <RadioGroup label="View">
                <RadioOption
                  testID="staff-view-by-role"
                  label={STAFF.byRole}
                  selected={view === "role"}
                  onPress={() => setView("role")}
                />
                <RadioOption
                  testID="staff-view-by-team"
                  label={STAFF.byTeam}
                  selected={view === "team"}
                  onPress={() => setView("team")}
                />
              </RadioGroup>
            </>
          ) : (
            <Text tone="muted" testID="staff-no-seasons">
              {STAFF.noSeasons}
            </Text>
          )}

          {view === "role" || !hasSeasons ? (
            <>
              {teamRoles
                .filter((r) => held(page, r) || (r.invitable && !r.retired))
                .map((r) => (
                  <RoleSection
                    key={r.key}
                    role={r}
                    roles={roles}
                    page={page}
                    holder={holder}
                    onPerson={(p, h) =>
                      open(h, () =>
                        router.push({
                          pathname: `${ORG}/staff/[adultId]`,
                          params: { orgId, adultId: p.adultId, origin: "staff" },
                        }),
                      )
                    }
                    onInvite={openInvite}
                  />
                ))}
              {hasSeasons && primary && seasonData ? (
                <GapsCard role={primary} season={seasonData} />
              ) : null}
            </>
          ) : seasonData ? (
            <ByTeam
              season={seasonData}
              role={primary}
              roleOf={roleOf}
              holder={holder}
              onAdd={(t, divisionId, h) =>
                primary &&
                open(h, () =>
                  router.push({
                    pathname: `${TEAM_BASE}/add-staff`,
                    params: {
                      orgId,
                      seasonId: seasonData.id,
                      divisionId,
                      teamId: t.id,
                      roleKey: primary.key,
                      origin: "staff",
                    },
                  }),
                )
              }
              onTeam={(t, divisionId, h) =>
                open(h, () =>
                  router.push({
                    pathname: TEAM_BASE,
                    params: { orgId, seasonId: seasonData.id, divisionId, teamId: t.id },
                  }),
                )
              }
            />
          ) : null}
          <InviteRowActions
            orgId={orgId}
            invite={sheetInvite}
            onClose={() => setSheetInviteId(null)}
          />
        </>
      ) : null}
    </Screen>
  );
}

/** Someone holds the role, or an invite for it is open. */
function held(page: StaffPageData, role: RoleDefinition): boolean {
  return (
    page.people.some((p) => p.memberships.some((m) => m.roleKey === role.key)) ||
    page.invites.some((i) => i.roleKey === role.key)
  );
}

/** One section of By role: the role's people (each once) and its pending invites. */
function RoleSection({
  role,
  roles,
  page,
  holder,
  onPerson,
  onInvite,
}: {
  role: RoleDefinition;
  roles: readonly RoleDefinition[];
  page: StaffPageData;
  holder: (id: string) => Holder;
  onPerson: (person: StaffPerson, h: Holder) => void;
  onInvite: (invite: StaffInviteRow, h: Holder) => void;
}) {
  const people = page.people.filter((p) => p.memberships.some((m) => m.roleKey === role.key));
  const invites = page.invites.filter((i) => i.roleKey === role.key);
  return (
    <Card>
      <Heading level="heading" testID="staff-section">
        {role.pluralLabel}
      </Heading>
      {people.length === 0 && invites.length === 0 ? (
        <Text tone="muted">{noneYet(role.pluralLabel)}</Text>
      ) : null}
      {people.map((p) => {
        const h = holder(`person-${p.adultId}`);
        // An org-wide role's row says what else the person is (007); a team role's row lists its teams, then any org-wide roles.
        const orgWide = role.scope === "org";
        const line = orgWide
          ? officeRowText(p, role, roles)
          : personTeamsLine(
              {
                memberships: p.memberships.filter((m) => m.roleKey === role.key),
                assignments: p.assignments.filter((a) => a.roleKey === role.key),
              },
              roles,
            ) + teamRowSuffix(p, roles);
        const alsoAdmin =
          !orgWide &&
          p.memberships.some((m) => roles.find((r) => r.key === m.roleKey)?.isAdmin === true);
        return (
          <Row
            key={p.adultId}
            ref={(n) => {
              h.current = n;
            }}
            testID="staff-person-row"
            title={`${p.firstName} ${p.lastName}`}
            subtitle={alsoAdmin ? `${line} · ${STAFF.alsoAdmin}` : line}
            onPress={() => onPerson(p, h)}
          />
        );
      })}
      {invites.map((i) => {
        const h = holder(`invite-${i.inviteId}`);
        const where = [i.team?.name, positionLabel(role, i.position)].filter(Boolean).join(" · ");
        return (
          <Row
            key={i.inviteId}
            ref={(n) => {
              h.current = n;
            }}
            testID="staff-invite-row"
            title={i.inviteeName}
            subtitle={where}
            status={{ tone: "warning", text: STAFF.invitePendingLabel }}
            accessibilityLabel={
              where
                ? `${i.inviteeName} · ${STAFF.invitePending}, ${where}`
                : `${i.inviteeName} · ${STAFF.invitePending}`
            }
            onPress={() => onInvite(i, h)}
          />
        );
      })}
    </Card>
  );
}

/** SI-17: the season's active teams with no member and no open invite in the role. */
function GapsCard({ role, season }: { role: RoleDefinition; season: SeasonDetail }) {
  const gaps = teamsWithout(season, role.key);
  return (
    <Card testID="staff-gaps-card">
      <Heading level="heading">{STAFF.gapsTitle(role.label)}</Heading>
      {gaps.length === 0 ? (
        <Text tone="muted" testID="staff-gaps-none">
          {STAFF.gapsNone(role.label)}
        </Text>
      ) : (
        gaps.map((t) => (
          <Text key={t.id} testID="staff-gap-row">
            {t.name}
          </Text>
        ))
      )}
    </Card>
  );
}

/** By team: each division's active teams with their staff, or "No coach" and Add. */
function ByTeam({
  season,
  role,
  roleOf,
  holder,
  onAdd,
  onTeam,
}: {
  season: SeasonDetail;
  role: RoleDefinition | undefined;
  roleOf: (key: string) => RoleDefinition | undefined;
  holder: (id: string) => Holder;
  onAdd: (team: Team, divisionId: string, h: Holder) => void;
  onTeam: (team: Team, divisionId: string, h: Holder) => void;
}) {
  const styles = useStyles();
  const divisions = [...season.divisions]
    .sort(compareDivisions)
    .filter((d) => d.teams.some((t) => t.archived === null));
  return (
    <>
      {divisions.map((d) => (
        <Card key={d.id}>
          <Heading level="heading" testID="staff-division-heading">
            {d.name}
          </Heading>
          {d.teams
            .filter((t) => t.archived === null)
            .map((t) => {
              const entries = t.staff ?? [];
              const inRole = role ? entries.some((e) => e.roleKey === role.key) : true;
              const names = entries.map((e) => {
                const who = e.kind === "member" ? `${e.firstName} ${e.lastName}` : e.inviteeName;
                const pos = positionLabel(roleOf(e.roleKey), e.position);
                const base = pos ? `${who} · ${pos}` : who;
                return e.kind === "invite" ? `${base} · ${STAFF.invitePending}` : base;
              });
              const subtitle =
                names.length > 0 ? names.join(", ") : role ? STAFF.noStaff(role.label) : undefined;
              const row = holder(`team-${t.id}`);
              const add = holder(`add-${t.id}`);
              return (
                <View key={t.id} style={styles.team}>
                  <Row
                    ref={(n) => {
                      row.current = n;
                    }}
                    testID="staff-team-row"
                    title={t.name}
                    {...(subtitle ? { subtitle } : {})}
                    onPress={() => onTeam(t, d.id, row)}
                  />
                  {!inRole && role && t.can.addStaff ? (
                    <Button
                      ref={(n) => {
                        add.current = n;
                      }}
                      variant="secondary"
                      label={TEAM_PAGE.addStaff(role.label)}
                      testID="staff-team-add"
                      onPress={() => onAdd(t, d.id, add)}
                    />
                  ) : null}
                </View>
              );
            })}
        </Card>
      ))}
    </>
  );
}
