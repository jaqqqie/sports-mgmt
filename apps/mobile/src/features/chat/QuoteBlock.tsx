import type { ChatPost } from "@sm/contracts";
import { Tappable, Text } from "@/ui";
import { ROOM } from "./wording";

/** The first line of a quoted post (spec US2-2: sender's name and its first line). */
export const firstLine = (text: string): string => text.split("\n")[0] ?? "";

/**
 * A reply's quoted post above its text (US2-2): one line with the sender's name and the start of the quote's first line, or "Message
 * removed" when the quoted post was removed (one line since 022, release blocker row 34). Tapping it jumps to the original. It sits inside the labelled post, so for a screen reader the post carries a
 * "Go to quoted message" action instead (`accessible={false}` here).
 */
export function QuoteBlock({
  postId,
  quote,
  onPress,
}: {
  postId: string;
  quote: NonNullable<ChatPost["quote"]>;
  onPress: () => void;
}) {
  return (
    <Tappable
      look="quote"
      label={`Quoted message from ${quote.senderName}`}
      accessible={false}
      onPress={onPress}
      testID={`chat-quote-${postId}`}
    >
      <Text variant="caption" tone="muted" numberOfLines={1}>
        <Text variant="label">{quote.senderName}</Text>
        {` ${quote.removed || quote.text === null ? ROOM.removed : firstLine(quote.text)}`}
      </Text>
    </Tappable>
  );
}
