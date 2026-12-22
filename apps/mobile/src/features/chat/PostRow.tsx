import type { ChatEmoji, ChatPost } from "@sm/contracts";
import { chatTagLabel, initials, postA11yLabel, textSegments, timeLabel } from "@sm/domain";
import type { Theme } from "@sm/theme";
import { Fragment, type ReactNode, useMemo, useRef } from "react";
import { Linking, PanResponder, useWindowDimensions, View } from "react-native";
import {
  Avatar,
  Icon,
  MAX_FONT_SCALE,
  makeStyles,
  smallAvatarSize,
  Tappable,
  Text,
  useTheme,
} from "@/ui";
import { EventCard, EventGone, useEnding } from "./EventCardView";
import { type CardEvent, cardSpoken } from "./eventCard";
import type { PostActions } from "./postActions";
import { QuoteBlock } from "./QuoteBlock";
import { ReactionChips } from "./ReactionChips";
import { COMPOSER, EVENT_CARD, MENU, ROOM } from "./wording";

const useStyles = makeStyles((t) => ({
  row: {
    flexDirection: "row" as const,
    alignItems: "flex-end" as const,
    gap: t.space.sm,
    paddingVertical: t.space.xs,
  },
  bubble: {
    alignSelf: "flex-start" as const,
    maxWidth: "100%" as const,
    gap: t.space.xs,
    paddingHorizontal: t.space.md,
    paddingVertical: t.space.sm,
    borderRadius: t.radius.lg,
    borderBottomLeftRadius: t.space.xs,
    backgroundColor: t.color.surface,
  },
  /** A card takes the bubble's full width, whatever the text (036). */
  wide: { alignSelf: "stretch" as const },
  body: { flex: 1, gap: t.space.xs },
  head: {
    flexDirection: "row" as const,
    flexWrap: "wrap" as const,
    alignItems: "baseline" as const,
    gap: t.space.sm,
  },
  content: { gap: t.space.xs, paddingVertical: t.space.xs },
  action: {
    minWidth: t.size.minTapTarget,
    minHeight: t.size.minTapTarget,
    paddingHorizontal: t.space.xs,
    alignItems: "center" as const,
    justifyContent: "center" as const,
  },
}));

/**
 * 023 US2-2: with no chips, Reply and React's 44 pt targets centre their words well below the text. Pull the row up by that slack
 * at the current text size, but never past the space between the text and the row (the text's bottom padding and the body's gap),
 * so the targets never cover the post's words; at large sizes the word fills the target and nothing moves.
 */
export function pullUpFor(t: Theme, fontScale: number): number {
  const scale = Math.min(fontScale, MAX_FONT_SCALE);
  const slack = Math.max(0, t.size.minTapTarget - t.type.label.lineHeight * scale) / 2;
  return Math.min(slack, t.space.xs * 2);
}

/** A swipe to the right by this much (and mostly horizontal) starts a reply (US2-1). */
const SWIPE_REPLY_DX = 64;

/** A post as the room draws it: the post, and whether it is still being sent (then `tag`: the event it was tagged with). */
export type PostView = {
  post: ChatPost;
  pending?: "sending" | "failed";
  tag?: CardEvent | null;
};

/**
 * One post (US1-4): an avatar and the sender's name and tag on the first of a group, the quote, the text with
 * highlighted mentions and tappable links, the reaction chips, and for a pending post its "Sending…" / "Not sent. Tap to retry." state.
 * The labelled element (`chat-post-<id>`) reads "Name, tag, time: text"; a long press opens the menu, and every action of the menu and the
 * swipe is also an accessibility action (FR-031). The text sits in a white bubble (035, G-3). One row under it holds the chips, Reply and
 * "⋯" when the post allows them, then "Edited" (one row since 022, so a post fits the list at the largest text on an iPhone SE; row 34):
 * Reply does what the menu's Reply does, "⋯" opens the menu (its six reactions are at the top).
 */
export function PostRow({
  view,
  startsGroup,
  actions,
  readOnly,
  highlighted,
  postRef,
  removedRef,
  onMenu,
  onAction,
  inRoom,
  onJump,
  onEvent,
  onToggle,
  onWho,
  onRetry,
}: {
  view: PostView;
  startsGroup: boolean;
  actions: PostActions;
  readOnly: boolean;
  highlighted: boolean;
  postRef: (node: unknown) => void;
  removedRef: (node: unknown) => void;
  onMenu: () => void;
  /** `reply` and the others of the menu, as accessibility actions and for the swipe. */
  onAction: (name: "reply" | "react" | "edit" | "copy" | "remove" | "report") => void;
  /** A member of the room, not an admin reading it: a member's schedule access never ends before the room's. */
  inRoom: boolean;
  onJump: (postId: string) => void;
  /** Opens the post's event; absent when this reader has no page for it (036). */
  onEvent?: (() => void) | undefined;
  onToggle: (emoji: ChatEmoji, mine: boolean) => void;
  onWho: (emoji: ChatEmoji) => void;
  onRetry: () => void;
}) {
  const styles = useStyles();
  const theme = useTheme();
  const { fontScale } = useWindowDimensions();
  const { post, pending } = view;
  const segments = useMemo(
    () => (post.text === null ? [] : textSegments(post.text, post.mentions)),
    [post.text, post.mentions],
  );
  const links = segments.flatMap((s) => (s.kind === "link" ? [s.href] : []));
  const quote = post.quote;
  const event = useEnding<CardEvent>(post.event ?? view.tag ?? null);
  // Its event was deleted while the room is open: a line keeps the card's place for this visit (036 A2).
  const hadEvent = useRef(false);
  if (event) hadEvent.current = true;
  const eventGone = !event && !post.removed && hadEvent.current;
  const goneText = inRoom ? EVENT_CARD.gone : EVENT_CARD.unavailable;
  const openEvent = post.event ? onEvent : undefined;
  // "⋯" whenever the menu has something to offer (in a read-only room that is Copy and Report).
  const more = Object.values(actions).some(Boolean);

  const replyRef = useRef(onAction);
  replyRef.current = onAction;
  const canReply = actions.reply && pending === undefined;
  const canReplyRef = useRef(canReply);
  canReplyRef.current = canReply;
  const swipe = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_e, g) =>
          canReplyRef.current && g.dx > 12 && Math.abs(g.dx) > 2 * Math.abs(g.dy),
        onPanResponderRelease: (_e, g) => {
          if (canReplyRef.current && g.dx >= SWIPE_REPLY_DX) replyRef.current("reply");
        },
      }),
    [],
  );

  const accessibilityActions = [
    ...(pending === undefined && actions.reply ? [{ name: "reply", label: MENU.reply }] : []),
    ...(pending === undefined && actions.react ? [{ name: "react", label: MENU.react }] : []),
    ...(pending === undefined && actions.edit ? [{ name: "edit", label: MENU.edit }] : []),
    ...(pending === undefined && actions.copy ? [{ name: "copy", label: MENU.copy }] : []),
    ...(pending === undefined && actions.remove ? [{ name: "remove", label: MENU.remove }] : []),
    ...(pending === undefined && actions.report ? [{ name: "report", label: MENU.report }] : []),
    ...(quote && !quote.removed ? [{ name: "quote", label: "Go to quoted message" }] : []),
    ...(openEvent ? [{ name: "event", label: EVENT_CARD.open }] : []),
    ...links.map((href, i) => ({ name: `link:${i}`, label: `Open ${href}` })),
  ];
  const onA11yAction = (name: string) => {
    if (name === "quote" && quote) onJump(quote.postId);
    else if (name === "event") openEvent?.();
    else if (name.startsWith("link:")) {
      const href = links[Number(name.slice(5))];
      if (href) void Linking.openURL(href);
    } else onAction(name as Parameters<typeof onAction>[0]);
  };

  // A post still being sent has no time yet (its `localTime` is a placeholder): the label leaves the time out.
  const base =
    pending === undefined
      ? postA11yLabel(post)
      : `${post.sender.name}, ${chatTagLabel(post.sender)}: ${post.text ?? ""}`;
  const label = `${base}${quote ? `, reply to ${quote.senderName}` : ""}${
    event ? `, ${cardSpoken(event)}` : eventGone ? `, ${goneText}` : ""
  }`;
  // On the name's line; a follow-up in a group has no such line, so its time is under the text.
  const timeText =
    pending === undefined ? (
      <Text variant="caption" tone="muted" testID={`chat-time-${post.id}`}>
        {timeLabel(post.localTime)}
      </Text>
    ) : null;

  let text: ReactNode;
  if (post.removed || post.text === null) {
    text = (
      <Text ref={removedRef} tone="muted" testID={`chat-removed-${post.id}`}>
        {ROOM.removed}
      </Text>
    );
  } else {
    text = (
      <Text testID={`chat-text-${post.id}`}>
        {segments.map((s, i) => {
          const key = `${i}-${s.kind}`;
          if (s.kind === "mention")
            return (
              <Text key={key} tone="accent" strong testID={`chat-mention-${post.id}-${s.adultId}`}>
                {s.text}
              </Text>
            );
          if (s.kind === "link")
            return (
              <Text
                key={key}
                tone="accent"
                underline
                accessibilityRole="link"
                testID={`chat-link-${post.id}`}
                onPress={() => void Linking.openURL(s.href)}
              >
                {s.text}
              </Text>
            );
          return <Fragment key={key}>{s.text}</Fragment>;
        })}
      </Text>
    );
  }

  return (
    <View style={styles.row} {...swipe.panHandlers}>
      <View style={{ width: smallAvatarSize(fontScale, theme.size.avatar) }}>
        {startsGroup ? (
          <Avatar
            initials={initials(post.sender.name)}
            label={post.sender.name}
            small={post.sender.place === "family" ? "quiet" : "ink"}
            testID={`chat-avatar-${post.id}`}
          />
        ) : null}
      </View>
      <View style={styles.body}>
        <Tappable
          ref={postRef}
          label={label}
          testID={`chat-post-${post.id}`}
          highlighted={highlighted}
          {...(pending === undefined ? { onLongPress: onMenu } : null)}
          actions={accessibilityActions}
          onAction={onA11yAction}
        >
          <View style={styles.content}>
            {startsGroup ? (
              <View style={styles.head}>
                <Text variant="label" testID={`chat-sender-${post.id}`}>
                  {post.sender.name}
                </Text>
                <Text variant="caption" tone="muted" testID={`chat-tag-${post.id}`}>
                  {chatTagLabel(post.sender)}
                </Text>
                {timeText}
              </View>
            ) : null}
            <View style={[styles.bubble, (event || eventGone) && styles.wide]}>
              {quote ? (
                <QuoteBlock postId={post.id} quote={quote} onPress={() => onJump(quote.postId)} />
              ) : null}
              {text}
              {event ? (
                <EventCard
                  postId={post.id}
                  event={event}
                  onPress={openEvent}
                  onLongPress={pending === undefined ? onMenu : undefined}
                />
              ) : eventGone ? (
                <EventGone postId={post.id} text={goneText} />
              ) : null}
            </View>
          </View>
        </Tappable>
        {pending === undefined ? (
          <View
            style={
              post.reactions.length === 0 && (actions.reply || more)
                ? { marginTop: -pullUpFor(theme, fontScale) }
                : undefined
            }
          >
            <ReactionChips
              post={post}
              disabled={readOnly}
              onToggle={onToggle}
              onWho={onWho}
              trailing={
                <>
                  {actions.reply ? (
                    <Tappable
                      label={ROOM.replyTo(post.sender.name)}
                      onPress={() => onAction("reply")}
                      testID={`chat-reply-${post.id}`}
                    >
                      <View style={styles.action}>
                        <Text variant="label" tone="muted" importantForAccessibility="no">
                          {MENU.reply}
                        </Text>
                      </View>
                    </Tappable>
                  ) : null}
                  {more ? (
                    <Tappable
                      label={ROOM.moreFor(post.sender.name)}
                      onPress={onMenu}
                      testID={`chat-more-${post.id}`}
                    >
                      <View style={styles.action}>
                        <Icon name="more" tone="muted" />
                      </View>
                    </Tappable>
                  ) : null}
                  {startsGroup ? null : timeText}
                  {post.edited && !post.removed ? (
                    <Text variant="caption" tone="muted" testID={`chat-edited-${post.id}`}>
                      {ROOM.edited}
                    </Text>
                  ) : null}
                </>
              }
            />
          </View>
        ) : null}
        {pending === "sending" ? (
          <Text variant="caption" tone="muted" testID={`chat-status-${post.id}`}>
            {COMPOSER.sending}
          </Text>
        ) : null}
        {pending === "failed" ? (
          <Tappable label={COMPOSER.notSent} testID={`chat-status-${post.id}`} onPress={onRetry}>
            <Text variant="label" importantForAccessibility="no">
              {COMPOSER.notSent}
            </Text>
          </Tappable>
        ) : null}
      </View>
    </View>
  );
}
