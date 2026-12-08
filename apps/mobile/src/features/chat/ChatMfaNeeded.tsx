import { useRouter } from "expo-router";
import { useRef } from "react";
import { View } from "react-native";
import { useInitialFocus } from "@/a11y/focus";
import { Button, makeStyles, Text } from "@/ui";
import { ROOM } from "./wording";

const useStyles = makeStyles((t) => ({
  box: { padding: t.space.lg, gap: t.space.lg },
}));

/**
 * An admin reading a room without a fresh second sign-in step (research R18, spec US4): the sentence and Go to Admin, nothing of the room.
 * The room reads its header again when it is focused again, so it opens once the admin has confirmed there.
 */
export function ChatMfaNeeded() {
  const styles = useStyles();
  const router = useRouter();
  const ref = useRef(null);
  useInitialFocus(ref);
  return (
    <View style={styles.box} testID="chat-mfa-needed">
      <View ref={ref} accessible>
        <Text>{ROOM.mfaNeeded}</Text>
      </View>
      <Button
        label={ROOM.goToAdmin}
        onPress={() => router.navigate("/(tabs)/admin")}
        testID="chat-mfa-go-admin"
      />
    </View>
  );
}
