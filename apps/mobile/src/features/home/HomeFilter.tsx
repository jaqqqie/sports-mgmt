import type { ChildSummary } from "@sm/contracts";
import { View } from "react-native";
import { ChildMark, makeStyles, Tappable, Text } from "@/ui";
import { chipNames } from "./ChildChips";
import { HOME } from "./wording";

const useStyles = makeStyles((t) => ({
  row: { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: t.space.sm },
  button: {
    minHeight: t.size.minTapTarget,
    minWidth: t.size.minTapTarget,
    paddingHorizontal: t.space.lg,
    borderRadius: t.radius.full,
    flexDirection: "row" as const,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    gap: t.space.sm,
    backgroundColor: t.color.surface,
    borderWidth: t.size.hairline,
    borderColor: t.color.border,
  },
  withMark: { paddingLeft: t.space.xs },
  selected: { backgroundColor: t.color.accent, borderColor: t.color.accent },
}));

function Choice({
  label,
  selected,
  onPress,
  testID,
  mark,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  testID: string;
  mark?: { name: string; colorSlot: number };
}) {
  const styles = useStyles();
  return (
    <Tappable label={label} selected={selected} onPress={onPress} testID={testID}>
      <View style={[styles.button, mark && styles.withMark, selected && styles.selected]}>
        {mark ? <ChildMark name={mark.name} colorSlot={mark.colorSlot} size={28} /> : null}
        <Text
          variant="label"
          tone={selected ? "onAccent" : "default"}
          importantForAccessibility="no"
        >
          {label}
        </Text>
      </View>
    </Tappable>
  );
}

/**
 * Home's own "Show" choice (029): Everyone, then each child with their mark and name. The chosen one is filled and spoken "selected",
 * so the state is not colour alone. Shown for two or more children; Schedule keeps its own choice.
 */
export function HomeFilter({
  kids,
  chosen,
  onChoose,
  idPrefix = "home-filter",
}: {
  kids: readonly ChildSummary[];
  chosen: string | null;
  onChoose: (childId: string | null) => void;
  /** Test ids are `<idPrefix>-all` and `<idPrefix>-<childId>`. */
  idPrefix?: string;
}) {
  const styles = useStyles();
  const names = chipNames(kids);
  return (
    <View style={styles.row}>
      <Choice
        label={HOME.everyone}
        selected={chosen === null}
        onPress={() => onChoose(null)}
        testID={`${idPrefix}-all`}
      />
      {kids.map((k) => {
        const name = names.get(k.id) ?? k.firstName;
        return (
          <Choice
            key={k.id}
            label={name}
            selected={chosen === k.id}
            onPress={() => onChoose(k.id)}
            testID={`${idPrefix}-${k.id}`}
            mark={{ name, colorSlot: k.colorSlot }}
          />
        );
      })}
    </View>
  );
}
