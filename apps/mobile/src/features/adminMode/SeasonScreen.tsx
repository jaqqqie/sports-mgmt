import type { SeasonPayments } from "@sm/contracts";
import { formatMoney } from "@sm/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter, useScrollToTop } from "expo-router";
import { type ComponentRef, type ReactNode, useCallback, useEffect, useRef } from "react";
import { type ScrollView, View } from "react-native";
import { useFocusWhenReady } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { handleOrgGone } from "@/features/admin/useAdminQueries";
import { listingSummary, useListing } from "@/features/clubs/useListing";
import { LISTING } from "@/features/clubs/wording";
import { LoadError, retryTransient } from "@/features/common/errors";
import { spokenMoney } from "@/features/fees/adminWording";
import { feesApi } from "@/features/fees/feesApi";
import { useOpeners } from "@/features/home/useOpeners";
import { type Href, to } from "@/features/manage/nav";
import { registrationApi } from "@/features/registration/registrationApi";
import { windowLine } from "@/features/registration/wording";
import { useSeasonNotice } from "@/features/seasons/seasonNotice";
import { staffApi } from "@/features/staff/staffApi";
import { SETTINGS } from "@/features/waitlist/wording";
import {
  Button,
  Card,
  EmptyState,
  Heading,
  makeStyles,
  Placeholder,
  Row,
  Screen,
  Tappable,
  Text,
} from "@/ui";
import { AdminHeader } from "./AdminHeader";
import { chooseSeason, useChosen } from "./choice";
import { noTeamCount, type SortTarget, sortOut } from "./sortOut";
import { type AdminData, useAdminData } from "./useAdminData";
import { ADMIN, CLUB, FEES, NO_SEASON, SETUP, SORT, seasonLine } from "./wording";

const useStyles = makeStyles((t) => ({
  section: { gap: t.space.sm },
  totals: { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: t.space.md },
  total: { flexGrow: 1, gap: t.space.xs },
}));

/** A read that is really broken: not "no longer allowed" (404) or "deleted elsewhere" (410), which the club's own read sorts out. */
const broken = (error: unknown): boolean =>
  error !== null && !(isApiError(error) && (error.status === 404 || error.status === 410));

/** What the Season screen reads beyond the shared data: staff, sign-ups (only to name the one child) and fees, each where allowed. */
function useSeasonReads(data: AdminData) {
  const { choice, can, season } = data;
  const orgId = choice?.orgId ?? "";
  const seasonId = choice?.seasonId ?? "";
  const on = seasonId !== "";
  const staff = useQuery({
    queryKey: queryKeys.staff(orgId, seasonId),
    queryFn: () => staffApi.page(orgId, seasonId),
    enabled: on && can("staff.read"),
    retry: retryTransient,
  });
  const registrations = useQuery({
    queryKey: queryKeys.seasonRegistrations(orgId, seasonId),
    queryFn: () => registrationApi.list(orgId, seasonId),
    enabled:
      on &&
      can("registrations.read") &&
      season.data !== undefined &&
      noTeamCount(season.data) === 1,
    retry: retryTransient,
  });
  const fees = useQuery({
    queryKey: queryKeys.seasonFees(orgId, seasonId),
    queryFn: () => feesApi.fees(orgId, seasonId),
    enabled: on && can("fees.read"),
    retry: retryTransient,
  });
  const payments = useQuery({
    queryKey: queryKeys.seasonPayments(orgId, seasonId),
    queryFn: () => feesApi.payments(orgId, seasonId),
    enabled: on && can("fees.read") && fees.data?.can.seePayments === true,
    retry: retryTransient,
  });
  return { staff, registrations, fees, payments };
}

function Totals({ summary }: { summary: SeasonPayments["summary"] }) {
  const styles = useStyles();
  const { paid, unpaid, refunded } = summary;
  const one = (label: string, count: number, money: string) => (
    <View style={styles.total}>
      <Text variant="caption" tone="muted">
        {label}
      </Text>
      <Text variant="title">{String(count)}</Text>
      <Text variant="caption">{money}</Text>
    </View>
  );
  return (
    <View style={styles.totals}>
      {one(FEES.paid, paid.count, formatMoney(paid.totalCents))}
      {one(FEES.unpaid, unpaid.count, FEES.owed(formatMoney(unpaid.owedCents)))}
      {one(FEES.refunded, refunded.count, formatMoney(refunded.totalCents))}
    </View>
  );
}

const spokenTotals = ({ paid, unpaid, refunded }: SeasonPayments["summary"]): string =>
  [
    FEES.heading,
    `${FEES.paid}, ${paid.count}, ${spokenMoney(paid.totalCents)}`,
    `${FEES.unpaid}, ${unpaid.count}, ${FEES.owed(spokenMoney(unpaid.owedCents))}`,
    `${FEES.refunded}, ${refunded.count}, ${spokenMoney(refunded.totalCents)}`,
  ].join(". ");

/**
 * Admin mode's first screen (I-8; 038 A2-A5, A9): the season's dates and state, "To sort out", the fee totals, Set-up, and the club's
 * links. Each part has its own reads and its own loading and error. The season's failures never navigate from here (this is the
 * stack's root): a season deleted elsewhere falls back to another once the club is read again.
 */
export function SeasonScreen() {
  const styles = useStyles();
  const router = useRouter();
  const queryClient = useQueryClient();
  const data = useAdminData();
  const { orgs, choice, org, detail, details, clubs, card, can, season, teamRole, rolesRead } =
    data;
  const { staff, registrations, fees, payments } = useSeasonReads(data);
  const orgId = choice?.orgId ?? "";
  const seasonId = choice?.seasonId ?? "";
  const s = season.data;
  const notice = useSeasonNotice(seasonId);
  // The first season is picked once: a club that answers later must not change the whole screen without a tap.
  const chosen = useChosen();
  useEffect(() => {
    if (chosen === null && orgId !== "") chooseSeason(orgId, seasonId === "" ? null : seasonId);
  }, [chosen, orgId, seasonId]);

  const listing = useListing({ kind: "org", id: orgId }, can("listing.manage"));

  const headingRef = useRef<ComponentRef<typeof Heading>>(null);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  useFocusWhenReady(headingRef, choice !== null);
  useScrollToTop(scrollRef);
  const { refFor, opened } = useOpeners(headingRef);
  const open = (id: string, href: Href) => {
    opened(id);
    router.push(href as never);
  };

  // Everything shown is read again when the screen comes back; one stable callback over this render's reads.
  const latest = useRef(() => {});
  latest.current = () => {
    void orgs.refetch();
    for (const d of details) void d.refetch();
    if (can("listing.manage")) void listing.refetch();
    if (seasonId === "") return;
    if (can("season_setup.read")) void season.refetch();
    if (can("staff.read")) void staff.refetch();
    if (registrations.data) void registrations.refetch();
    if (can("fees.read")) void fees.refetch();
    if (payments.data) void payments.refetch();
  };
  useRefreshOnFocus(useCallback(() => latest.current(), []));

  // A club's own 404: no longer one of its staff (goes Home and says so).
  const goneOrg = clubs.find((_, i) => {
    const e = details[i]?.error;
    return isApiError(e) && e.status === 404;
  })?.org.id;
  useEffect(() => {
    if (goneOrg) handleOrgGone(queryClient, goneOrg);
  }, [goneOrg, queryClient]);
  const seasonGone = isApiError(season.error, "gone");
  useEffect(() => {
    if (seasonGone && orgId !== "")
      void queryClient.invalidateQueries({ queryKey: queryKeys.org(orgId), exact: true });
  }, [seasonGone, orgId, queryClient]);

  const rows = sortOut({
    season: s,
    teamRole,
    staff: staff.data,
    registrations: registrations.data,
    fees: fees.data,
  });
  const sorting =
    season.isPending ||
    (can("staff.read") && (staff.isPending || rolesRead.isPending)) ||
    (can("fees.read") && fees.isPending) ||
    registrations.isLoading;
  // Fees have their own section and error box.
  const sortFailed = [
    season,
    staff,
    registrations,
    // Without the roles nobody can say which teams have no coach.
    ...(can("staff.read") ? [rolesRead] : []),
  ].filter((q) => broken(q.error) && !q.data);
  const clubsFailed = details.filter((d) => broken(d.error) && !d.data);
  // Loaded, nothing failed, and no organization came back (043): say so, never a blank page.
  const noClubs =
    data.me.data !== undefined &&
    !data.waiting &&
    !orgs.isError &&
    clubsFailed.length === 0 &&
    choice === null;
  const hrefOf = (t: SortTarget): Href => {
    const params = { orgId, seasonId };
    switch (t.to) {
      case "team":
        return to.result({
          kind: "adminTeam",
          ...params,
          divisionId: t.divisionId,
          teamId: t.teamId,
        });
      case "registration":
        return to.result({ kind: "registration", ...params, registrationId: t.registrationId });
      case "division":
        return to.division(orgId, seasonId, t.divisionId);
      case "staffByTeam":
        return to.staff(orgId, "team");
      case "noTeamList":
        return to.signUps(orgId, seasonId, "none");
      case "teams":
        return to.teams(orgId, seasonId);
      case "people":
        return to.staff(orgId);
      case "fees":
        return to.season(orgId, seasonId, "fees");
    }
  };
  const link = (id: string, title: string, href: Href, subtitle?: string): ReactNode => (
    <Row
      key={id}
      ref={refFor(id)}
      testID={`admin-link-${id}`}
      title={title}
      {...(subtitle ? { subtitle } : {})}
      onPress={() => open(id, href)}
    />
  );
  const feeState =
    fees.data?.stripe === "connected"
      ? FEES.connected
      : fees.data?.stripe === "needs_details"
        ? FEES.needsDetails
        : FEES.notConnected;

  return (
    <Screen scroll scrollRef={scrollRef} headerless testID="admin-season">
      <AdminHeader />
      {orgs.isError && !orgs.data ? (
        <LoadError error={orgs.error} onRetry={() => void orgs.refetch()} />
      ) : null}
      {data.waiting && !orgs.isError ? <Placeholder /> : null}
      {clubsFailed[0] ? (
        <LoadError
          error={clubsFailed[0].error}
          onRetry={() => {
            for (const d of clubsFailed) void d.refetch();
          }}
        />
      ) : null}
      {noClubs ? (
        <EmptyState
          testID="admin-no-clubs"
          title={ADMIN.noClubs.title}
          body={ADMIN.noClubs.body}
          action={{
            label: ADMIN.noClubs.retry,
            onPress: () => {
              void data.me.refetch();
              void orgs.refetch();
            },
          }}
        />
      ) : null}
      {notice ? (
        <Text
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          testID="admin-season-notice"
        >
          {notice}
        </Text>
      ) : null}
      {choice && seasonId === "" && detail?.data ? (
        <>
          <EmptyState
            testID="admin-no-season"
            title={NO_SEASON.title}
            body={can("season_setup.manage") ? NO_SEASON.body : NO_SEASON.readOnly}
          />
          {can("season_setup.manage") ? (
            <Button
              ref={refFor("new-season")}
              label={ADMIN.newSeason}
              testID="admin-new-season"
              onPress={() => open("new-season", to.newSeason(orgId))}
            />
          ) : null}
        </>
      ) : null}
      {choice && seasonId !== "" ? (
        <>
          {card && detail?.data ? (
            <View style={styles.section}>
              <Heading ref={headingRef} level="display" testID="admin-season-heading">
                {card.name}
              </Heading>
              <Text tone="muted" testID="admin-season-line">
                {seasonLine({ ...card, today: detail.data.seasons.today })}
              </Text>
            </View>
          ) : null}
          <View style={styles.section} testID="admin-sort">
            <Heading level="heading" testID="admin-sort-heading">
              {SORT.heading(rows.length)}
            </Heading>
            {sortFailed[0] ? (
              <LoadError
                error={sortFailed[0].error}
                onRetry={() => {
                  for (const q of sortFailed) void q.refetch();
                }}
              />
            ) : null}
            {rows.map((r) => (
              <Row
                key={r.id}
                ref={refFor(`sort-${r.id}`)}
                testID={`admin-sort-${r.id}`}
                title={r.title}
                {...(r.detail ? { subtitle: r.detail } : {})}
                accessibilityLabel={[r.title, r.detail, r.action].filter(Boolean).join(", ")}
                trailing={<Text variant="label">{r.action}</Text>}
                onPress={() => open(`sort-${r.id}`, hrefOf(r.target))}
              />
            ))}
            {sorting && sortFailed.length === 0 ? <Placeholder /> : null}
            {!sorting && sortFailed.length === 0 && rows.length === 0 ? (
              <Text tone="muted" testID="admin-sort-none">
                {SORT.none}
              </Text>
            ) : null}
          </View>
          {can("fees.read") ? (
            <View style={styles.section} testID="admin-fees">
              <Heading level="heading">{FEES.heading}</Heading>
              {[fees, payments]
                .filter((q) => broken(q.error) && !q.data)
                .slice(0, 1)
                .map((q) => (
                  <LoadError key="failed" error={q.error} onRetry={() => void q.refetch()} />
                ))}
              {fees.isPending || payments.isLoading ? <Placeholder kind="card" /> : null}
              {fees.data ? <Text tone="muted">{feeState}</Text> : null}
              {payments.data ? (
                <Tappable
                  ref={refFor("payments")}
                  label={spokenTotals(payments.data.summary)}
                  testID="admin-fee-totals"
                  onPress={() => open("payments", to.payments(orgId, seasonId))}
                >
                  <Card>
                    <Totals summary={payments.data.summary} />
                  </Card>
                </Tappable>
              ) : null}
              {fees.data && fees.data.fee === null && fees.data.can.setFee
                ? link("set-fee", FEES.set, to.season(orgId, seasonId, "fees"))
                : null}
            </View>
          ) : null}
          {s ? (
            <View style={styles.section}>
              <Heading level="heading">{SETUP.heading}</Heading>
              {link(
                "divisions",
                SETUP.divisions,
                to.season(orgId, seasonId),
                String(s.divisions.length),
              )}
              {link("teams", SETUP.teams, to.teams(orgId, seasonId), String(s.teamCount))}
              {s.registration
                ? link(
                    "signups",
                    SETUP.signUps,
                    to.season(orgId, seasonId),
                    windowLine(s.registration),
                  )
                : null}
              {s.waitlist && s.can.edit
                ? link("waitlist", SETTINGS.title, to.waitlist(orgId, seasonId))
                : null}
              {can("schedules.read")
                ? link(
                    "schedule",
                    SETUP.schedule,
                    to.seasonSchedule(orgId, seasonId),
                    SETUP.scheduleDetail,
                  )
                : null}
              {s.can.edit ? link("details", SETUP.details, to.editSeason(orgId, seasonId)) : null}
            </View>
          ) : null}
        </>
      ) : null}
      {org ? (
        <View style={styles.section} testID="admin-club">
          <Heading level="heading">{org.name}</Heading>
          {can("staff.read")
            ? link(
                "admins",
                CLUB.admins,
                to.org(orgId, "admins"),
                detail?.data ? String(detail.data.admins.length) : undefined,
              )
            : null}
          {can("activity.read") ? link("activity", CLUB.activity, to.activity(orgId)) : null}
          {link(
            "seasons",
            CLUB.seasons,
            to.org(orgId),
            detail?.data
              ? String(detail.data.seasons.items.length + detail.data.seasons.archivedCount)
              : undefined,
          )}
          {can("listing.manage")
            ? link("listing", LISTING.title, to.listing(orgId), listingSummary(listing.data))
            : null}
        </View>
      ) : null}
    </Screen>
  );
}
