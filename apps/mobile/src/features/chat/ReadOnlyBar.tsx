import { View } from "react-native";
import { makeStyles, Text } from "@/ui";
import { ROOM } from "./wording";

const useStyles = makeStyles((t) => ({
  bar: {
    padding: t.space.lg,
    backgroundColor: t.color.surface,
    borderTopWidth: t.size.hairline,
    borderTopColor: t.color.border,
  },
}));

/** In place of the composer in an archived season's or team's room (spec US5-5, CH14). */
export function ReadOnlyBar({ team }: { team: boolean }) {
  const styles = useStyles();
  return (
    <View style={styles.bar} accessible testID="chat-readonly-bar">
      <Text>{team ? ROOM.readOnlyTeam : ROOM.readOnlySeason}</Text>
    </View>
  );
}
