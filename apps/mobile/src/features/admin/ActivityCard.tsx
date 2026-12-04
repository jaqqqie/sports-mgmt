import type { LeagueActivityItem, OrgActivityItem } from "@sm/contracts";
import { leagueActivitySentence, orgActivitySentence } from "@sm/domain";
import type { ComponentRef, ReactNode, Ref } from "react";
import { View } from "react-native";
import { formatWhen } from "@/features/common/format";
import { Button, Card, Heading, ListItem, makeStyles, Text } from "@/ui";

const useStyles = makeStyles((t) => ({ list: { gap: t.space.sm } }));

export type ActivityLine = { id: string; text: string; at: string };

/** One sentence and its time per line: the rows both the org and the league activity use. */
export function ActivityLines({
  lines,
  testID,
}: {
  lines: readonly ActivityLine[];
  testID: string;
}) {
  const styles = useStyles();
  return (
    <View style={styles.list}>
      {lines.map((line) => (
        <ListItem key={line.id} testID={testID} title={line.text} subtitle={formatWhen(line.at)} />
      ))}
    </View>
  );
}

/** Org audit entries in plain language (FR-022), as rendered by `@sm/domain`'s `orgActivitySentence`: who, what, when. */
export function OrgActivityList({
  items,
  orgName,
}: {
  items: readonly OrgActivityItem[];
  orgName: string;
}) {
  return (
    <ActivityLines
      testID="org-activity-item"
      lines={items.map((item) => ({
        id: item.id,
        text: orgActivitySentence(item, { orgName }),
        at: item.at,
      }))}
    />
  );
}

/** League audit entries in plain language (008b FR-012), as rendered by `@sm/domain`'s `leagueActivitySentence`. */
export function LeagueActivityList({
  items,
  leagueName,
}: {
  items: readonly LeagueActivityItem[];
  leagueName: string;
}) {
  return (
    <ActivityLines
      testID="league-activity-item"
      lines={items.map((item) => ({
        id: item.id,
        text: leagueActivitySentence(item, { leagueName }),
        at: item.at,
      }))}
    />
  );
}

/**
 * The card of an activity feed: a title, the latest lines (`children`) and See all. Defaults are the org page's 5A card
 * (ids `org-activity-*`); the league page passes its own title and `testIDPrefix`.
 */
export function ActivityCard({
  empty,
  title = "Activity",
  testIDPrefix = "org-activity",
  seeAllRef,
  onSeeAll,
  children,
}: {
  /** True when there are no lines: says so, and hides See all. */
  empty: boolean;
  title?: string;
  testIDPrefix?: string;
  seeAllRef?: Ref<ComponentRef<typeof Button>>;
  onSeeAll: () => void;
  children: ReactNode;
}) {
  return (
    <Card testID={`${testIDPrefix}-card`}>
      <Heading level="heading" testID={`${testIDPrefix}-title`}>
        {title}
      </Heading>
      {empty ? <Text tone="muted">Nothing has changed yet.</Text> : null}
      {children}
      {empty ? null : (
        <Button
          {...(seeAllRef ? { ref: seeAllRef } : {})}
          variant="secondary"
          label="See all activity"
          testID={`${testIDPrefix}-see-all`}
          onPress={onSeeAll}
        />
      )}
    </Card>
  );
}
