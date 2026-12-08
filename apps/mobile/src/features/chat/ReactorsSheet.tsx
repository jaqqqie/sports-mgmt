import { CHAT_EMOJI_GLYPH } from "@sm/contracts";
import { chatTagLabel } from "@sm/domain";
import { useQuery } from "@tanstack/react-query";
import { useRef } from "react";
import { View } from "react-native";
import { useFocusWhenReady } from "@/a11y/focus";
import { queryKeys } from "@/api/keys";
import { LoadError, retryTransient } from "@/features/common/errors";
import { Button, Heading, makeStyles, Text } from "@/ui";
import { chatApi } from "./chatApi";
import { Sheet } from "./Sheet";
import { REACTORS } from "./wording";

const useStyles = makeStyles((t) => ({
  group: { gap: t.space.xs },
}));

/** Who reacted (spec US2-3, CH8): every emoji with its count, then each person by name and tag. Focus starts on the heading. */
export function ReactorsSheet({ postId, onClose }: { postId: string; onClose: () => void }) {
  const styles = useStyles();
  const headingRef = useRef(null);
  const q = useQuery({
    queryKey: queryKeys.chatReactors(postId),
    queryFn: () => chatApi.reactors(postId),
    retry: retryTransient,
    gcTime: 0,
  });
  useFocusWhenReady(headingRef, true);
  return (
    <Sheet testID="chat-reactors" onClose={onClose}>
      <Heading ref={headingRef} level="heading" testID="chat-reactors-heading">
        {REACTORS.heading}
      </Heading>
      {q.isError ? <LoadError error={q.error} onRetry={() => void q.refetch()} /> : null}
      {q.data?.emojis.map((e) => (
        <View key={e.emoji} style={styles.group}>
          <Text
            variant="label"
            accessibilityRole="header"
            testID={`chat-reactors-emoji-${e.emoji}`}
          >{`${CHAT_EMOJI_GLYPH[e.emoji]} ${e.people.length}`}</Text>
          {e.people.map((p) => (
            <Text key={p.adultId} testID={`chat-reactors-person-${p.adultId}`}>
              {`${p.name}, ${chatTagLabel(p)}`}
            </Text>
          ))}
        </View>
      ))}
      <Button
        variant="secondary"
        label={REACTORS.close}
        onPress={onClose}
        testID="chat-reactors-close"
      />
    </Sheet>
  );
}
