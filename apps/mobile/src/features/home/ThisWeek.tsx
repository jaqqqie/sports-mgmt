import { View } from "react-native";
import { Heading, makeStyles, Placeholder, Text } from "@/ui";
import type { FamilyEvent } from "./familyApi";
import { WeekRow } from "./WeekRow";
import { HOME } from "./wording";

const useStyles = makeStyles((t) => ({
  section: { gap: t.space.sm },
  list: {
    backgroundColor: t.color.surface,
    borderRadius: t.radius.lg,
    overflow: "hidden" as const,
  },
  empty: { padding: t.space.lg },
}));

/**
 * "This week" (G-1): the other events up to 7 days after the org's today, as one white block of rows: date, title, time line and the
 * children's marks. With none: "Nothing else this week". While the first read is out: placeholder rows.
 */
export function ThisWeek({
  events,
  loading,
  slots,
  onOpen,
  refFor,
}: {
  events: FamilyEvent[];
  loading: boolean;
  slots: ReadonlyMap<string, number>;
  onOpen: (e: FamilyEvent) => void;
  refFor: (id: string) => (node: unknown) => void;
}) {
  const styles = useStyles();
  return (
    <View testID="home-week" style={styles.section}>
      <Heading level="heading">{HOME.thisWeek}</Heading>
      {loading ? (
        <Placeholder rows={2} />
      ) : events.length === 0 ? (
        <View style={[styles.list, styles.empty]}>
          <Text tone="muted" testID="home-week-empty">
            {HOME.nothingElse}
          </Text>
        </View>
      ) : (
        <View style={styles.list}>
          {events.map((e, i) => (
            <WeekRow
              key={e.id}
              event={e}
              last={i === events.length - 1}
              slots={slots}
              testID={`home-week-row-${e.id}`}
              rowRef={refFor(`home-week-row-${e.id}`)}
              onPress={() => onOpen(e)}
            />
          ))}
        </View>
      )}
    </View>
  );
}
