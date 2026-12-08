import { CHAT_EMOJI_GLYPH, CHAT_EMOJIS, type ChatEmoji, type ChatPost } from "@sm/contracts";
import { useCallback, useRef } from "react";
import { View } from "react-native";
import { useInitialFocus } from "@/a11y/focus";
import { Button, makeStyles, Tappable, Text } from "@/ui";
import type { PostActions } from "./postActions";
import { Sheet } from "./Sheet";
import { EMOJI_NAMES, MENU } from "./wording";

const useStyles = makeStyles((t) => ({
  reactions: { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: t.space.sm },
}));

/**
 * The long-press menu (spec US2-1, CH3): the six reactions in a row, then Reply, Edit, Copy, Remove and Report as the post allows,
 * then Close. Opens with focus on the first reaction (or the first action); Close returns focus to the post (the room does that).
 */
export function PostMenuSheet({
  post,
  actions,
  onReact,
  onAction,
  onClose,
}: {
  post: ChatPost;
  actions: PostActions;
  onReact: (emoji: ChatEmoji) => void;
  onAction: (name: "reply" | "edit" | "copy" | "remove" | "report") => void;
  onClose: () => void;
}) {
  const styles = useStyles();
  const first = useRef<unknown>(null);
  useInitialFocus(first);
  const grab = useCallback((node: unknown) => {
    if (node) first.current = node;
  }, []);
  // The first control that exists takes focus: the first reaction, else the first action, else Close.
  const order = ["react", "reply", "edit", "copy", "remove", "report"] as const;
  const firstKey = order.find((k) => actions[k]) ?? "close";
  const refFor = (k: string) => (k === firstKey ? { ref: grab } : {});
  const mine = new Set(post.reactions.filter((r) => r.mine).map((r) => r.emoji));
  return (
    <Sheet testID="chat-menu" onClose={onClose}>
      {actions.react ? (
        <View style={styles.reactions}>
          {CHAT_EMOJIS.map((emoji) => (
            <Tappable
              key={emoji}
              {...(emoji === CHAT_EMOJIS[0] ? refFor("react") : {})}
              look="chip"
              on={mine.has(emoji)}
              selected={mine.has(emoji)}
              label={EMOJI_NAMES[emoji]}
              onPress={() => onReact(emoji)}
              testID={`chat-menu-react-${emoji}`}
            >
              <Text variant="heading" importantForAccessibility="no">
                {CHAT_EMOJI_GLYPH[emoji]}
              </Text>
            </Tappable>
          ))}
        </View>
      ) : null}
      {actions.reply ? (
        <Button
          {...refFor("reply")}
          variant="secondary"
          label={MENU.reply}
          onPress={() => onAction("reply")}
          testID="chat-menu-reply"
        />
      ) : null}
      {actions.edit ? (
        <Button
          {...refFor("edit")}
          variant="secondary"
          label={MENU.edit}
          onPress={() => onAction("edit")}
          testID="chat-menu-edit"
        />
      ) : null}
      {actions.copy ? (
        <Button
          {...refFor("copy")}
          variant="secondary"
          label={MENU.copy}
          onPress={() => onAction("copy")}
          testID="chat-menu-copy"
        />
      ) : null}
      {actions.remove ? (
        <Button
          {...refFor("remove")}
          variant="danger"
          label={MENU.remove}
          onPress={() => onAction("remove")}
          testID="chat-menu-remove"
        />
      ) : null}
      {actions.report ? (
        <Button
          {...refFor("report")}
          variant="secondary"
          label={MENU.report}
          onPress={() => onAction("report")}
          testID="chat-menu-report"
        />
      ) : null}
      <Button
        {...refFor("close")}
        variant="secondary"
        label={MENU.close}
        onPress={onClose}
        testID="chat-menu-close"
      />
    </Sheet>
  );
}
