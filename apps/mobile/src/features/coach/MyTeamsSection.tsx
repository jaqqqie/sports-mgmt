import type { MyTeamsResponse } from "@sm/contracts";
import { type ComponentRef, type Ref, type RefObject, useRef } from "react";
import { View } from "react-native";
import { LoadError } from "@/features/common/errors";
import { EMERGENCY } from "@/features/emergency/wording";
import { type Go, to } from "@/features/manage/nav";
import { QUICK, spoken } from "@/features/manage/wording";
import {
  Button,
  Card,
  EmptyState,
  Heading,
  Icon,
  makeStyles,
  Placeholder,
  Tappable,
  Text,
} from "@/ui";
import { ROW_MAX_FONT_SCALE } from "@/ui/Row";
import { MaxFontScaleContext } from "@/ui/Text";
import type { useMyTeams } from "./useMyTeams";
import { MY_TEAMS, myTeamCaption } from "./wording";

const useStyles = makeStyles((t) => ({
  block: { gap: t.space.md },
  group: { gap: t.space.sm },
  title: { flexDirection: "row" as const, alignItems: "center" as const, gap: t.space.md },
  titleText: { flex: 1, gap: t.space.xs },
  actions: { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: t.space.sm },
}));

type Team = MyTeamsResponse["orgs"][number]["seasons"][number]["teams"][number];

/** A stable ref per key, kept across renders (each opener needs its own, so Back can focus it). */
function useRefs() {
  const refs = useRef(new Map<string, RefObject<unknown>>());
  return (key: string): RefObject<unknown> => {
    let ref = refs.current.get(key);
    if (!ref) {
      ref = { current: null };
      refs.current.set(key, ref);
    }
    return ref;
  };
}

/**
 * One team (020 US1 AS-2): its name and today's caption ("Head coach · with Kendra Price"), opening the coach team page, then three
 * outline quick actions: Roster (the team page at its Roster card), Schedule (the coach team schedule) and Chat (the team's room,
 * only when the adult is in it). The title keeps 015's id `my-teams-row` and spoken text "<team>, <caption>".
 */
function TeamCard({
  row,
  inRoom,
  go,
  refFor,
}: {
  row: Team;
  inRoom: boolean;
  go: Go;
  refFor: (key: string) => RefObject<unknown>;
}) {
  const styles = useStyles();
  const caption = myTeamCaption(row);
  const id = row.teamId;
  const titleRef = refFor(`title-${id}`);
  const rosterRef = refFor(`roster-${id}`);
  const scheduleRef = refFor(`schedule-${id}`);
  const chatRef = refFor(`chat-${id}`);
  return (
    <Card testID={`manage-team-card-${id}`}>
      <MaxFontScaleContext.Provider value={ROW_MAX_FONT_SCALE}>
        <Tappable
          ref={titleRef as RefObject<ComponentRef<typeof Tappable>>}
          label={spoken(row.teamName, caption)}
          testID="my-teams-row"
          onPress={() => go(titleRef, to.coachTeam(id))}
        >
          <View style={styles.title}>
            <View style={styles.titleText}>
              <Text variant="heading">{row.teamName}</Text>
              <Text variant="caption" tone="muted">
                {caption}
              </Text>
            </View>
            <Icon name="chevron" tone="muted" />
          </View>
        </Tappable>
      </MaxFontScaleContext.Provider>
      <View style={styles.actions}>
        <Button
          ref={rosterRef as RefObject<ComponentRef<typeof Button>>}
          variant="secondary"
          label={QUICK.roster}
          accessibilityLabel={spoken(QUICK.roster, row.teamName)}
          testID={`manage-team-roster-${id}`}
          onPress={() => go(rosterRef, to.coachTeam(id, "roster"))}
        />
        <Button
          ref={scheduleRef as RefObject<ComponentRef<typeof Button>>}
          variant="secondary"
          label={QUICK.schedule}
          accessibilityLabel={spoken(QUICK.schedule, row.teamName)}
          testID={`manage-team-schedule-${id}`}
          onPress={() => go(scheduleRef, to.coachSchedule(id))}
        />
        {inRoom ? (
          <Button
            ref={chatRef as RefObject<ComponentRef<typeof Button>>}
            variant="secondary"
            label={QUICK.chat}
            accessibilityLabel={spoken(QUICK.chat, row.teamName)}
            testID={`manage-team-chat-${id}`}
            onPress={() => go(chatRef, to.teamChat(id))}
          />
        ) : null}
      </View>
    </Card>
  );
}

/**
 * The coach's teams (015's list as cards, 020 US1 AS-2): "My teams", then the teams the adult is on now, grouped
 * by org (the org's name only when there are several) and season ("Fall 2027 · In season"), one card per team. Today's empty texts.
 */
export function MyTeamsSection({
  teams,
  inRoom,
  go,
  headingRef,
}: {
  teams: ReturnType<typeof useMyTeams>;
  inRoom: (teamId: string) => boolean;
  go: Go;
  headingRef: Ref<ComponentRef<typeof Heading>>;
}) {
  const styles = useStyles();
  const refFor = useRefs();
  const orgs = teams.data?.orgs ?? [];
  const several = orgs.length > 1;
  const withTeams = orgs.filter((o) => o.seasons.some((s) => s.teams.length > 0));
  const empty = teams.isSuccess && withTeams.length === 0;
  const onlyOrg = orgs.length === 1 ? orgs[0] : undefined;
  return (
    <View testID="manage-my-teams" style={styles.block}>
      <Heading ref={headingRef} level="display" testID="my-teams-heading">
        {MY_TEAMS.title}
      </Heading>
      {teams.isError ? (
        <>
          <LoadError error={teams.error} onRetry={() => void teams.refetch()} />
          {/* 048: the saved emergency details work without signal, when this list can't load. */}
          <Button
            ref={refFor("emergency") as RefObject<ComponentRef<typeof Button>>}
            variant="secondary"
            label={EMERGENCY.title}
            testID="my-teams-emergency"
            onPress={() => go(refFor("emergency"), to.emergency())}
          />
        </>
      ) : null}
      {empty ? (
        <EmptyState
          testID="my-teams-empty"
          title={onlyOrg ? MY_TEAMS.empty(onlyOrg.org.name) : MY_TEAMS.emptyMany}
        />
      ) : null}
      {teams.isPending ? <Placeholder /> : null}
      {withTeams.map(({ org, seasons }) => (
        <View key={org.id} style={styles.block}>
          {several ? (
            <Heading level="heading" testID="my-teams-org-heading">
              {org.name}
            </Heading>
          ) : null}
          {seasons
            .filter((s) => s.teams.length > 0)
            .map(({ season, teams: rows }) => (
              <View key={season.id} style={styles.group}>
                <Heading level="heading" testID="my-teams-season-heading">
                  {MY_TEAMS.seasonLine(season.name, season.status)}
                </Heading>
                {rows.map((row) => (
                  <TeamCard
                    key={row.teamId}
                    row={row}
                    inRoom={inRoom(row.teamId)}
                    go={go}
                    refFor={refFor}
                  />
                ))}
              </View>
            ))}
        </View>
      ))}
    </View>
  );
}
