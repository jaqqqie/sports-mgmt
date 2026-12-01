import type { OrgActivityItem } from "@sm/contracts";
import { orgActivitySentence } from "@sm/domain";
import { View } from "react-native";
import { formatWhen } from "@/features/common/format";
import { Button, Card, Heading, ListItem, makeStyles, Text } from "@/ui";

const useStyles = makeStyles((t) => ({ list: { gap: t.space.sm } }));

/** Org audit entries in plain language (FR-022), as rendered by `@sm/domain`'s `orgActivitySentence`: who, what, when. */
export function OrgActivityList({
  items,
  orgName,
}: {
  items: readonly OrgActivityItem[];
  orgName: string;
}) {
  const styles = useStyles();
  return (
    <View style={styles.list}>
      {items.map((item) => (
        <ListItem
          key={item.id}
          testID="org-activity-item"
          title={orgActivitySentence(item, { orgName })}
          subtitle={formatWhen(item.at)}
        />
      ))}
    </View>
  );
}

/** The Activity card of org page 5A: the latest items and See all. */
export function ActivityCard({
  items,
  orgName,
  onSeeAll,
}: {
  items: readonly OrgActivityItem[];
  orgName: string;
  onSeeAll: () => void;
}) {
  return (
    <Card testID="org-activity-card">
      <Heading level="heading" testID="org-activity-title">
        Activity
      </Heading>
      {items.length === 0 ? <Text tone="muted">Nothing has changed yet.</Text> : null}
      <OrgActivityList items={items} orgName={orgName} />
      {items.length > 0 ? (
        <Button
          variant="secondary"
          label="See all activity"
          testID="org-activity-see-all"
          onPress={onSeeAll}
        />
      ) : null}
    </Card>
  );
}
