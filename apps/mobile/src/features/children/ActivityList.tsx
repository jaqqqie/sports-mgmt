import type { ActivityItem } from "@sm/contracts";
import { activityText } from "@sm/domain";
import { View } from "react-native";
import { formatWhen } from "@/features/common/format";
import { ListItem, makeStyles } from "@/ui";

const useStyles = makeStyles((t) => ({ list: { gap: t.space.sm } }));

/**
 * The child's audit entries in plain language (FR-027), as rendered by `@sm/domain`'s `activityText`:
 * who, what and when. Date-of-birth values never reach the screen (the service sends a flag only).
 */
export function ActivityList({
  items,
  childName,
}: {
  items: readonly ActivityItem[];
  childName: string;
}) {
  const styles = useStyles();
  return (
    <View style={styles.list}>
      {items.map((item) => (
        <ListItem
          key={item.id}
          testID={`activity-item-${item.id}`}
          title={activityText(item, { childName })}
          subtitle={formatWhen(item.at)}
        />
      ))}
    </View>
  );
}
