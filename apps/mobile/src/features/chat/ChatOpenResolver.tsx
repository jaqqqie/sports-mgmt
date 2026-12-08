import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useEffect, useRef } from "react";
import { ActivityIndicator, View } from "react-native";
import { isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { LoadError, retryTransient } from "@/features/common/errors";
import { makeStyles, useTheme } from "@/ui";
import { chatApi } from "./chatApi";
import { lostRoom } from "./lostAccess";

const useStyles = makeStyles((t) => ({
  box: {
    flex: 1,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    gap: t.space.lg,
    padding: t.space.lg,
  },
}));

/**
 * A chat push opens here (`push/handlers.ts` pushes `/(tabs)/chat/open/[postId]`, research F11): ask which room the post is in, then REPLACE
 * this screen with the room at that post, so Back lands on the Chat root and never on this page. The answer holds only a team id, also for an
 * admin whose second step is stale (the room then shows `ChatMfaNeeded`). A 404 is lost access: the sentence is announced and the stack goes
 * to the Chat root (`dismissTo`, not a push: the stack is `[chat]`, never `[chat, chat]`). Shows only a spinner until then, nothing of the room.
 */
export function ChatOpenResolver({ postId }: { postId: string }) {
  const styles = useStyles();
  const theme = useTheme();
  const router = useRouter();
  const q = useQuery({
    queryKey: queryKeys.chatPostRoom(postId),
    queryFn: () => chatApi.postRoom(postId),
    enabled: postId !== "",
    retry: retryTransient,
    gcTime: 0,
  });
  const done = useRef(false);
  const teamId = q.data?.teamId;
  const gone = isApiError(q.error, "not_found");
  useEffect(() => {
    if (done.current) return;
    if (teamId) {
      done.current = true;
      router.replace({ pathname: "/(tabs)/chat/[teamId]", params: { teamId, at: postId } });
    } else if (gone) {
      done.current = true;
      lostRoom("chat");
    }
  }, [teamId, gone, postId, router]);
  return (
    <View style={styles.box}>
      <ActivityIndicator
        color={theme.color.accent}
        accessibilityLabel="Opening chat"
        testID="chat-open-loading"
      />
      {q.isError && !gone ? <LoadError error={q.error} onRetry={() => void q.refetch()} /> : null}
    </View>
  );
}
