import { View } from "react-native";
import { ChildMark, Icon, makeStyles } from "@/ui";
import type { TeamKid } from "./useTeamKids";

const useStyles = makeStyles((t) => ({
  row: { flexDirection: "row" as const, alignItems: "center" as const },
  group: {
    borderRadius: t.radius.full,
    backgroundColor: t.color.statusNeutral,
    alignItems: "center" as const,
    justifyContent: "center" as const,
  },
}));

/** What stands for a room (035): the marks of the adult's children on the team, overlapping, else a group icon. Decoration: the row or header says the names. */
export function RoomMark({ kids, size }: { kids: readonly TeamKid[]; size: number }) {
  const styles = useStyles();
  return (
    <View
      style={styles.row}
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {kids.length === 0 ? (
        <View style={[styles.group, { width: size, height: size }]}>
          <Icon name="family" />
        </View>
      ) : (
        kids.map((k, i) => (
          <View key={k.id} style={{ marginLeft: i === 0 ? 0 : -Math.round(size / 3) }}>
            <ChildMark name={k.name} colorSlot={k.colorSlot} size={size} />
          </View>
        ))
      )}
    </View>
  );
}
