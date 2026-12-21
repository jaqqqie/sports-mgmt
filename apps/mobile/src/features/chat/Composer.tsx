import {
  CHAT_COUNTER_FROM,
  CHAT_TEXT_MAX,
  type ChatPost,
  chatLength,
  normalizeChatText,
} from "@sm/contracts";
import { randomUUID } from "expo-crypto";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { focusNode } from "@/a11y/focus";
import { AlertText } from "@/features/common/errors";
import { Button, Glass, IconButton, MessageField, makeStyles, Text, useTheme } from "@/ui";
import type { ChatPeopleData } from "./chatApi";
import { getDraft, setDraft } from "./drafts";
import { chatErrorMessage } from "./errors";
import { MentionPicker, matchesMention, mentionCandidates, type Person } from "./MentionPicker";
import { firstLine } from "./QuoteBlock";
import { COMPOSER } from "./wording";

const useStyles = makeStyles((t) => ({
  wrap: {
    gap: t.space.sm,
    paddingHorizontal: t.space.lg,
    paddingVertical: t.space.sm,
  },
  inner: {
    width: "100%" as const,
    maxWidth: t.layout.maxContentWidth,
    alignSelf: "center" as const,
    gap: t.space.sm,
  },
  bar: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: t.space.sm,
    backgroundColor: t.color.surfaceRaised,
    borderRadius: t.radius.md,
    borderWidth: t.size.hairline,
    borderColor: t.color.border,
    paddingLeft: t.space.md,
  },
  barText: { flex: 1 },
  actions: { flexDirection: "row" as const, gap: t.space.sm, justifyContent: "flex-end" as const },
  row: {
    flexDirection: "row" as const,
    alignItems: "flex-end" as const,
    gap: t.space.sm,
    padding: t.space.xs,
  },
}));

/** A post as the composer hands it to the room: the room sends it, shows it pending and retries it with the same `postId`. */
export type OutgoingPost = {
  postId: string;
  text: string;
  quotePostId: string | null;
  mentionAdultIds: string[];
  quote: ChatPost["quote"];
  /** The event this post is about (031), set by the room from its tag. */
  eventId?: string | null;
};

/** `@Name` references that still appear in the text (contracts: each `mentionAdultIds` entry must appear as "@" + its name). */
const stillMentioned = (text: string, picked: Map<string, string>): string[] =>
  [...picked].filter(([, name]) => text.includes(`@${name}`)).map(([id]) => id);

/**
 * The composer (spec US1-5, US2-2, US2-4, US3-1): the text field, the counter from 900 characters, Send, the reply bar, the edit bar, the
 * @ picker and the refusal sentence. What is typed is kept as the room's draft (`drafts.ts`) until it is sent. A post gets its id when
 * Send is first tapped; the room keeps it on the pending post, so a retry never posts twice (ADR 0014).
 */
export function Composer({
  teamId,
  adultId,
  people,
  replyTo,
  onStopReply,
  editing,
  onCancelEdit,
  onSend,
  onSaveEdit,
  onTyping,
  onTypingStop,
  restore,
  focusNonce,
  eventTag = null,
}: {
  teamId: string;
  adultId: string | null;
  people: ChatPeopleData | undefined;
  replyTo: ChatPost | null;
  onStopReply: () => void;
  /** The post being edited (looked up fresh by the room: its version changes when it is refreshed). */
  editing: ChatPost | null;
  onCancelEdit: () => void;
  onSend: (post: OutgoingPost) => void;
  onSaveEdit: (post: ChatPost, text: string, mentionAdultIds: string[]) => Promise<void>;
  onTyping: () => void;
  /** The field was emptied or its text sent: the room's other viewers lose the typing line at once. */
  onTypingStop: () => void;
  /** Text to put back (a send the server refused: nothing typed is lost). */
  restore: { text: string; nonce: number; error?: string } | null;
  /** Moves focus to the field (and raises the keyboard) when it changes from 0 (Reply). */
  focusNonce: number;
  /** "About Thursday's practice" above the field, with a way to remove it (031 A1); null when the post is about nothing. */
  eventTag?: { label: string; onRemove: () => void } | null;
}) {
  const styles = useStyles();
  const theme = useTheme();
  const [text, setTextState] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const picked = useRef(new Map<string, string>());
  const touched = useRef(false);
  const inputRef = useRef<unknown>(null);
  const stash = useRef<{ text: string; picked: Map<string, string> } | null>(null);
  const editingId = editing?.id ?? null;

  // The saved draft comes back once the adult's id is known, unless something was typed already.
  useEffect(() => {
    if (adultId && !touched.current) setTextState(getDraft(adultId, teamId));
  }, [adultId, teamId]);

  const setText = (next: string) => {
    touched.current = true;
    setTextState(next);
    if (adultId && editingId === null) setDraft(adultId, teamId, next);
    if (editingId === null) {
      if (next !== "") onTyping();
      else if (textRef.current !== "") onTypingStop();
    }
  };

  // Edit mode: the post's text replaces what was typed (kept aside), and Cancel or Save brings it back.
  const editingPost = useRef<ChatPost | null>(null);
  editingPost.current = editing;
  const textRef = useRef(text);
  textRef.current = text;
  useEffect(() => {
    if (editingId === null) return;
    const post = editingPost.current;
    if (!post) return;
    stash.current = { text: textRef.current, picked: new Map(picked.current) };
    picked.current = new Map(
      post.mentions.filter((m) => m.inRoom).map((m) => [m.adultId, m.snapshot] as const),
    );
    setError(null);
    setTextState(post.text ?? "");
  }, [editingId]);
  const leaveEdit = () => {
    const back = stash.current;
    stash.current = null;
    picked.current = back?.picked ?? new Map();
    setTextState(back?.text ?? "");
    setError(null);
  };

  const restored = useRef(0);
  useEffect(() => {
    if (!restore || restore.nonce === restored.current) return;
    restored.current = restore.nonce;
    touched.current = true;
    setTextState(restore.text);
    setError(restore.error ?? null);
    if (adultId) setDraft(adultId, teamId, restore.text);
  }, [restore, adultId, teamId]);
  useEffect(() => {
    if (focusNonce > 0) focusNode(inputRef.current, { keyboard: true });
  }, [focusNonce]);

  const normalized = normalizeChatText(text);
  const length = chatLength(normalized ?? text);
  const tooLong = normalized !== null && length > CHAT_TEXT_MAX;
  const canSubmit = normalized !== null && !tooLong;

  // The @ picker: "@word" being typed at the end of the text, at the start or after a space.
  const typed = /(^|\s)@([^\s@]*)$/.exec(text);
  const options: Person[] =
    typed && people
      ? mentionCandidates(people, adultId).filter((p) => matchesMention(p.name, typed[2] ?? ""))
      : [];
  const pick = (p: Person) => {
    if (!typed) return;
    picked.current.set(p.adultId, p.name);
    setText(`${text.slice(0, typed.index + (typed[1]?.length ?? 0))}@${p.name} `);
  };

  const send = () => {
    if (!canSubmit || normalized === null) return;
    onSend({
      postId: randomUUID(),
      text: normalized,
      quotePostId: replyTo?.id ?? null,
      mentionAdultIds: stillMentioned(normalized, picked.current),
      quote: replyTo
        ? {
            postId: replyTo.id,
            cursor: replyTo.cursor,
            senderName: replyTo.sender.name,
            text: replyTo.text,
            removed: false,
          }
        : null,
    });
    picked.current = new Map();
    setError(null);
    setTextState("");
    if (adultId) setDraft(adultId, teamId, "");
    onTypingStop();
    onStopReply();
  };

  const save = async () => {
    if (!editing || !canSubmit || normalized === null || saving) return;
    setSaving(true);
    setError(null);
    try {
      await onSaveEdit(editing, normalized, stillMentioned(normalized, picked.current));
      leaveEdit();
      onCancelEdit();
    } catch (e) {
      setError(chatErrorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.inner}>
        {error ? <AlertText message={error} testID="chat-composer-error" /> : null}
        {replyTo && !editing ? (
          <View style={styles.bar} testID="chat-reply-bar">
            <View style={styles.barText}>
              <Text variant="label">{COMPOSER.replyingTo(replyTo.sender.name)}</Text>
              <Text variant="caption" tone="muted" numberOfLines={1}>
                {firstLine(replyTo.text ?? "")}
              </Text>
            </View>
            <IconButton
              icon="close"
              label={COMPOSER.stopReplying}
              onPress={onStopReply}
              testID="chat-reply-cancel"
            />
          </View>
        ) : null}
        {editing ? (
          <View style={styles.bar} testID="chat-edit-bar">
            <View style={styles.barText}>
              <Text variant="label">{COMPOSER.editing}</Text>
            </View>
            <View style={styles.actions}>
              <Button
                variant="secondary"
                label={COMPOSER.cancel}
                onPress={() => {
                  leaveEdit();
                  onCancelEdit();
                }}
                testID="chat-edit-cancel"
              />
              <Button
                label={COMPOSER.save}
                onPress={() => void save()}
                disabled={!canSubmit}
                loading={saving}
                testID="chat-edit-save"
              />
            </View>
          </View>
        ) : null}
        {eventTag && !editing ? (
          <View style={styles.bar} testID="chat-event-tag">
            <View style={styles.barText}>
              <Text variant="label">{eventTag.label}</Text>
            </View>
            <IconButton
              icon="close"
              label={COMPOSER.removeEventTag}
              onPress={eventTag.onRemove}
              testID="chat-event-tag-remove"
            />
          </View>
        ) : null}
        <MentionPicker options={options} onPick={pick} />
        {length >= CHAT_COUNTER_FROM ? (
          <Text
            variant="caption"
            tone={tooLong ? "danger" : "muted"}
            accessibilityLiveRegion="polite"
            testID="chat-counter"
          >
            {tooLong ? COMPOSER.tooLong : COMPOSER.left(CHAT_TEXT_MAX - length)}
          </Text>
        ) : null}
        <Glass radius={theme.radius.sheet}>
          <View style={styles.row}>
            <MessageField
              bare
              ref={(node) => {
                inputRef.current = node;
              }}
              value={text}
              onChangeText={setText}
              placeholder={COMPOSER.placeholder}
              testID="chat-composer"
            />
            {editing ? null : (
              <IconButton
                icon="send"
                look="filled"
                label={COMPOSER.send}
                onPress={send}
                disabled={!canSubmit}
                testID="chat-send"
              />
            )}
          </View>
        </Glass>
      </View>
    </View>
  );
}
