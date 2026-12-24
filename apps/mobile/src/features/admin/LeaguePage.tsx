import { Stack, useRouter, useScrollToTop } from "expo-router";
import { type ComponentRef, type ReactNode, type RefObject, useCallback, useRef } from "react";
import { type ScrollView, View } from "react-native";
import { useFocusWhenReady, useReturnFocus } from "@/a11y/focus";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { listingSummary, useListing } from "@/features/clubs/useListing";
import { LISTING } from "@/features/clubs/wording";
import { LoadError } from "@/features/common/errors";
import { ApprovalCard } from "@/features/start/ApprovalCard";
import { ClubMemberRow } from "@/features/start/ClubMemberRow";
import { CLUBS } from "@/features/start/wording";
import { Button, Card, Heading, makeStyles, Placeholder, Row, Screen, Text } from "@/ui";
import { ActivityCard, LeagueActivityList } from "./ActivityCard";
import { useLeague } from "./useLeagueQueries";
import { LEAGUE } from "./wording";

const useStyles = makeStyles((t) => ({ list: { gap: t.space.sm } }));

/** The Member organizations card lists at most this many names; the member list has them all (spec US1 scenario 5). */
const MEMBER_PREVIEW = 5;

/**
 * League page H1, one scroll (spec "Visual design"): the league's name and "League · <n> member organizations", the
 * Member organizations card, the League admins card and the League activity card, each only with its permission
 * (`LeagueDetail.permissions`, never a role). No seasons card until 008c. Used as admin mode's root for a person with
 * one league and no club (`root`: no native header, so it keeps clear of the status bar) and as the pushed
 * `league/[leagueId]` route. Focus: the league name heading; Back from the member list or the activity page focuses the
 * See all row that opened it.
 */
export function LeaguePage({
  leagueId,
  root = false,
  top,
}: {
  leagueId: string;
  root?: boolean;
  /** 038: a row above everything (the way out of admin mode). */
  top?: ReactNode;
}) {
  const styles = useStyles();
  const router = useRouter();
  const league = useLeague(leagueId);
  const headingRef = useRef<ComponentRef<typeof Text>>(null);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const membersRef = useRef<ComponentRef<typeof Button>>(null);
  const activityRef = useRef<ComponentRef<typeof Button>>(null);
  useFocusWhenReady(headingRef, league.isSuccess);
  useScrollToTop(scrollRef);
  const rememberOpener = useReturnFocus(headingRef as RefObject<unknown>);
  useRefreshOnFocus(league.refetch);
  const listingRef = useRef<ComponentRef<typeof Button>>(null);
  const canList = league.data?.permissions.includes("league_listing.manage") ?? false;
  const listing = useListing({ kind: "league", id: leagueId }, canList);
  const listingAgain = useRef(() => {});
  listingAgain.current = () => {
    if (canList) void listing.refetch();
  };
  useRefreshOnFocus(useCallback(() => listingAgain.current(), []));

  const data = league.data;
  const can = (permission: NonNullable<typeof data>["permissions"][number]) =>
    data?.permissions.includes(permission) ?? false;
  const open = (ref: RefObject<unknown>, page: "members" | "activity") => {
    rememberOpener(ref);
    router.push({
      pathname:
        page === "members"
          ? "/(tabs)/admin/league/[leagueId]/members"
          : "/(tabs)/admin/league/[leagueId]/activity",
      params: { leagueId },
    });
  };
  return (
    <Screen scroll scrollRef={scrollRef} headerless={root}>
      <Stack.Screen options={{ title: data?.name ?? "League" }} />
      {top}
      {league.isError ? (
        <LoadError error={league.error} onRetry={() => void league.refetch()} />
      ) : null}
      {league.isPending ? <Placeholder /> : null}
      {data ? (
        <>
          <Heading ref={headingRef} level="display" testID="league-name-heading">
            {data.name}
          </Heading>
          <Text tone="muted" testID="league-subtitle">
            {LEAGUE.subtitle(data.memberOrgCount)}
          </Text>
          <ApprovalCard
            kind="league"
            id={leagueId}
            name={data.name}
            approval={data.approval}
            canManage={can("league_clubs.manage")}
          />
          {canList ? (
            <Row
              ref={listingRef}
              testID="league-listing"
              title={LISTING.title}
              subtitle={listingSummary(listing.data)}
              onPress={() => {
                rememberOpener(listingRef as RefObject<unknown>);
                router.push({
                  pathname: "/(tabs)/admin/league/[leagueId]/listing",
                  params: { leagueId },
                });
              }}
            />
          ) : null}
          <Card testID="league-members-card">
            <Heading level="heading">{LEAGUE.membersTitle}</Heading>
            {data.members.length === 0 ? <Text tone="muted">{LEAGUE.membersEmpty}</Text> : null}
            <View style={styles.list}>
              {data.members.slice(0, MEMBER_PREVIEW).map((m) => (
                <ClubMemberRow
                  key={m.id}
                  leagueId={leagueId}
                  member={m}
                  canInvite={can("league_clubs.manage")}
                />
              ))}
            </View>
            {can("league_clubs.manage") ? (
              <Button
                label={CLUBS.addOne}
                testID="league-add-club"
                onPress={() =>
                  router.push({
                    pathname: "/(tabs)/admin/league/[leagueId]/add-clubs",
                    params: { leagueId },
                  })
                }
              />
            ) : null}
            {data.members.length > 0 ? (
              <Button
                ref={membersRef}
                variant="secondary"
                label={LEAGUE.seeAllMembers}
                testID="league-members-see-all"
                onPress={() => open(membersRef as RefObject<unknown>, "members")}
              />
            ) : null}
            <Text variant="caption" tone="muted">
              {LEAGUE.teamLine}
            </Text>
          </Card>
          {can("league_admins.read") ? (
            <Card testID="league-admins-card">
              <Heading level="heading">{LEAGUE.adminsTitle}</Heading>
              <View style={styles.list}>
                {data.admins.map((a) => {
                  const name = `${a.firstName} ${a.lastName}`;
                  return (
                    <Row
                      key={a.membershipId}
                      testID="league-admin-row"
                      title={name}
                      accessibilityLabel={a.isMe ? `${name}, ${LEAGUE.you}` : name}
                      {...(a.isMe ? { trailing: <Text tone="muted">{LEAGUE.you}</Text> } : {})}
                    />
                  );
                })}
                {data.openInvites.map((i) => (
                  <Row
                    key={i.inviteId}
                    testID="league-invite-row"
                    title={i.inviteeName}
                    status={{ tone: "warning", text: LEAGUE.invitePending }}
                    accessibilityLabel={`${i.inviteeName}, ${LEAGUE.invitePending}`}
                  />
                ))}
              </View>
            </Card>
          ) : null}
          {can("league_activity.read") ? (
            <ActivityCard
              title={LEAGUE.activityTitle}
              testIDPrefix="league-activity"
              seeAllRef={activityRef}
              empty={data.activity.length === 0}
              onSeeAll={() => open(activityRef as RefObject<unknown>, "activity")}
            >
              <LeagueActivityList items={data.activity} leagueName={data.name} />
            </ActivityCard>
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}
