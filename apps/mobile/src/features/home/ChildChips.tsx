import type { ChildSummary } from "@sm/contracts";
import { View } from "react-native";
import { FilterButton, makeStyles } from "@/ui";
import { SCHEDULE_VIEW } from "./wording";

const useStyles = makeStyles((t) => ({
  row: { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: t.space.sm },
}));

/** A chip's name: the child's display name, or "First Last" when another child has the same display name (spec Edge cases). */
export function chipNames(kids: readonly ChildSummary[]): Map<string, string> {
  const shown = (k: ChildSummary) => k.preferredName ?? k.firstName;
  const seen = new Map<string, number>();
  for (const k of kids) seen.set(shown(k), (seen.get(shown(k)) ?? 0) + 1);
  return new Map(
    kids.map((k) => [
      k.id,
      (seen.get(shown(k)) ?? 0) > 1 ? `${k.firstName} ${k.lastName}` : shown(k),
    ]),
  );
}

/** "All" and one chip per child, in the Family list's order (FR-002); the chosen one is filled and spoken "selected". */
export function ChildChips({
  kids,
  chosen,
  onChoose,
}: {
  kids: readonly ChildSummary[];
  chosen: string | null;
  onChoose: (childId: string | null) => void;
}) {
  const styles = useStyles();
  const names = chipNames(kids);
  return (
    <View style={styles.row}>
      <FilterButton
        label={SCHEDULE_VIEW.all}
        selected={chosen === null}
        onPress={() => onChoose(null)}
        testID="schedule-chip-all"
      />
      {kids.map((k) => (
        <FilterButton
          key={k.id}
          label={names.get(k.id) ?? k.firstName}
          selected={chosen === k.id}
          onPress={() => onChoose(k.id)}
          testID={`schedule-chip-${k.id}`}
        />
      ))}
    </View>
  );
}
