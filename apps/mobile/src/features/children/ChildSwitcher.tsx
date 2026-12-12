import type { ChildSummary } from "@sm/contracts";
import { View } from "react-native";
import { chipNames } from "@/features/home/ChildChips";
import { Button, FilterButton, makeStyles } from "@/ui";
import { CHILD_PAGE } from "./wording";

const useStyles = makeStyles((t) => ({
  // Wraps onto more lines (many children, large text): no horizontal scroll, so every child stays in reading order.
  row: { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: t.space.sm },
}));

/**
 * The child switcher (018 FR-002, US1 AS-1/2): one button per child in the Family list's order (display name, or "First Last" when
 * two share one: 017's `chipNames`), the current one filled and spoken "selected", then "+ Add" (spoken "Add a child"). Shown only
 * with two or more children; the page swaps the child in place.
 */
export function ChildSwitcher({
  kids,
  current,
  onSwitch,
  onAdd,
}: {
  kids: readonly ChildSummary[];
  current: string;
  onSwitch: (childId: string) => void;
  onAdd: () => void;
}) {
  const styles = useStyles();
  if (kids.length < 2) return null;
  const names = chipNames(kids);
  return (
    <View style={styles.row} testID="child-switcher">
      {kids.map((k) => (
        <FilterButton
          key={k.id}
          label={names.get(k.id) ?? k.firstName}
          selected={k.id === current}
          onPress={() => {
            if (k.id !== current) onSwitch(k.id);
          }}
          testID={`child-switch-${k.id}`}
        />
      ))}
      <Button
        variant="secondary"
        label={CHILD_PAGE.add}
        accessibilityLabel={CHILD_PAGE.addSpoken}
        onPress={onAdd}
        testID="child-switch-add"
      />
    </View>
  );
}
