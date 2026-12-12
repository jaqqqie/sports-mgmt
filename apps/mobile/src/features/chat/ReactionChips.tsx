import { CHAT_EMOJI_GLYPH, CHAT_EMOJIS, type ChatEmoji, type ChatPost } from "@sm/contracts";
import { reactionA11yLabel } from "@sm/domain";
import type { ReactNode } from "react";
import { View } from "react-native";
import { makeStyles, Tappable, Text } from "@/ui";

const useStyles = makeStyles((t) => ({
  row: {
    flexDirection: "row" as const,
    flexWrap: "wrap" as const,
    alignItems: "center" as const,
    gap: t.space.xs,
  },
}));

/**
 * The chips under a post (US2-3): the emoji and its count, in the server's display order; selected (a thicker border, not colour alone)
 * when it includes me. A tap adds or takes back my reaction; a long press lists who reacted. In a read-only room a tap does nothing, but who reacted can still be read.
 * `trailing` (the post's Reply and React) sits in the same wrapping row, after the chips, so a post with reactions takes one line less at
 * large text (022, release blocker row 34).
 */
export function ReactionChips({
  post,
  disabled,
  onToggle,
  onWho,
  trailing,
}: {
  post: ChatPost;
  disabled: boolean;
  onToggle: (emoji: ChatEmoji, mine: boolean) => void;
  onWho: (emoji: ChatEmoji) => void;
  trailing?: ReactNode;
}) {
  const styles = useStyles();
  if (post.reactions.length === 0 && !trailing) return null;
  // The display order is the contracts' (👍 ❤️ 😂 😮 😢 🙏), whatever order the answer came in.
  const chips = [...post.reactions].sort(
    (a, b) => CHAT_EMOJIS.indexOf(a.emoji) - CHAT_EMOJIS.indexOf(b.emoji),
  );
  return (
    <View style={styles.row}>
      {chips.map((r) => (
        <Tappable
          key={r.emoji}
          look="chip"
          on={r.mine}
          selected={r.mine}
          label={reactionA11yLabel(r)}
          onPress={disabled ? undefined : () => onToggle(r.emoji, r.mine)}
          onLongPress={() => onWho(r.emoji)}
          testID={`chat-reaction-${post.id}-${r.emoji}`}
        >
          <Text
            variant="label"
            importantForAccessibility="no"
          >{`${CHAT_EMOJI_GLYPH[r.emoji]} ${r.count}`}</Text>
        </Tappable>
      ))}
      {trailing}
    </View>
  );
}
