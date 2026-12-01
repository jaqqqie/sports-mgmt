import type { ReactNode } from "react";
import { View } from "react-native";
import { makeStyles } from "./theme";

const useStyles = makeStyles((t) => ({
  card: {
    backgroundColor: t.color.surface,
    borderRadius: t.radius.md,
    borderWidth: t.size.hairline,
    borderColor: t.color.border,
    padding: t.space.lg,
    gap: t.space.sm,
  },
}));

export function Card({ children, testID }: { children: ReactNode; testID?: string }) {
  const styles = useStyles();
  return (
    <View testID={testID} style={styles.card}>
      {children}
    </View>
  );
}
