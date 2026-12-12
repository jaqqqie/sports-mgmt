import { useRouter } from "expo-router";
import { View } from "react-native";
import { Button, Heading, makeStyles, Placeholder } from "@/ui";
import { FamilyEventRow } from "./FamilyEventRow";
import type { FamilyEvent } from "./familyApi";
import { HOME } from "./wording";

const useStyles = makeStyles((t) => ({ section: { gap: t.space.sm } }));

/** Next up (US1 AS-6): the next two events that are not today's cards, and Full schedule, which switches to the Schedule tab. */
export function NextUp({
  events,
  loading = false,
  onOpen,
  refFor,
}: {
  events: FamilyEvent[];
  /** The first read is still out: placeholder rows in Next up's own place (spec Edge "Loading"). */
  loading?: boolean;
  onOpen: (e: FamilyEvent) => void;
  refFor: (id: string) => (node: unknown) => void;
}) {
  const styles = useStyles();
  const router = useRouter();
  if (loading)
    return (
      <View testID="home-next-loading" style={styles.section}>
        <Heading level="heading">{HOME.nextUp}</Heading>
        <Placeholder rows={2} />
      </View>
    );
  if (events.length === 0) return null;
  return (
    <View testID="home-next" style={styles.section}>
      <Heading level="heading">{HOME.nextUp}</Heading>
      {events.map((e) => (
        <FamilyEventRow
          key={e.id}
          ref={refFor(`home-next-row-${e.id}`)}
          event={e}
          showDay
          onPress={() => onOpen(e)}
          testID={`home-next-row-${e.id}`}
        />
      ))}
      <Button
        label={HOME.fullSchedule}
        variant="secondary"
        // Switch tabs (NAVIGATE pushes a second copy when Schedule's stack is deeper than its root), then pop that stack to its root.
        onPress={() => {
          router.navigate("/(tabs)/schedule");
          router.dismissAll();
        }}
        testID="home-full-schedule"
      />
    </View>
  );
}
