import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useRef } from "react";
import { View } from "react-native";
import { useInitialFocus } from "@/a11y/focus";
import { api } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { Button, makeStyles, Text } from "@/ui";
import { ROOM } from "./wording";

const useStyles = makeStyles((t) => ({
  box: { padding: t.space.lg, gap: t.space.lg },
}));

/**
 * An admin reading a room without a fresh second sign-in step (research R18, spec US4): the sentence and Go to Admin, nothing of the room.
 * Go to Admin opens the page behind the second-step check: for an admin with no team the Manage root IS the gated Admin root
 * (`/(tabs)/admin`, the stack popped to its root); for a coach-admin the root is My teams, which is not gated, so it opens
 * `admin/orgs` with My teams under it (`withAnchor`).
 * The room reads its header again when it is focused again, so it opens once the admin has confirmed there.
 */
export function ChatMfaNeeded() {
  const styles = useStyles();
  const router = useRouter();
  const me = useQuery({ queryKey: queryKeys.me, queryFn: api.me });
  const ref = useRef(null);
  useInitialFocus(ref);
  return (
    <View style={styles.box} testID="chat-mfa-needed">
      <View ref={ref} accessible>
        <Text>{ROOM.mfaNeeded}</Text>
      </View>
      <Button
        label={ROOM.goToAdmin}
        onPress={() => {
          if ((me.data?.teams.count ?? 0) > 0) {
            router.navigate("/(tabs)/admin/orgs", { withAnchor: true });
          } else {
            // Switch to Manage, then pop its stack to the Admin root (NAVIGATE alone pushes a copy when the stack is deeper).
            router.navigate("/(tabs)/admin");
            router.dismissAll();
          }
        }}
        testID="chat-mfa-go-admin"
      />
    </View>
  );
}
