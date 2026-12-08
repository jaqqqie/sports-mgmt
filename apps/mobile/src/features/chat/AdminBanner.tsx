import type { ComponentRef } from "react";
import { View } from "react-native";
import { makeStyles, Text } from "@/ui";
import { ROOM } from "./wording";

const useStyles = makeStyles((t) => ({
  banner: {
    marginHorizontal: t.space.lg,
    marginTop: t.space.sm,
    padding: t.space.md,
    borderRadius: t.radius.md,
    borderWidth: t.size.hairline,
    borderColor: t.color.border,
    backgroundColor: t.color.surfaceRaised,
  },
}));

/** "You're not a member of this room. …" (spec US4-2, CH9): shown to an admin reading a room they are not a member of; the focus target on open. */
export function AdminBanner({
  bannerRef,
}: {
  bannerRef: (node: ComponentRef<typeof View> | null) => void;
}) {
  const styles = useStyles();
  return (
    <View ref={bannerRef} accessible style={styles.banner} testID="chat-room-banner">
      <Text>{ROOM.adminBanner}</Text>
    </View>
  );
}
