import {
  CHAT_TYPING_SHOW_MS,
  type ChatEmoji,
  type ChatPost,
  type ChatRoomHeader,
} from "@sm/contracts";
import { groupPosts } from "@sm/domain";
import { useQueryClient } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import { randomUUID } from "expo-crypto";
import { Stack, useFocusEffect, useRouter } from "expo-router";
import { type ComponentRef, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, View } from "react-native";
import { announce } from "@/a11y/announce";
import { focusNode, useFocusWhenReady } from "@/a11y/focus";
import { isApiError, isNetworkError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { AlertText, LoadError } from "@/features/common/errors";
import {
  ConfirmDialog,
  makeStyles,
  Placeholder,
  SystemFontAbove,
  Text,
  useFrameInsets,
  useKeyboardShown,
  useTheme,
} from "@/ui";
import { ROW_MAX_FONT_SCALE } from "@/ui/Row";
import { MaxFontScaleContext } from "@/ui/Text";
import { AdminBanner } from "./AdminBanner";
import { Composer, type OutgoingPost } from "./Composer";
import { type ChatPeopleData, chatApi } from "./chatApi";
import { chatErrorMessage, isArchivedRefusal, isEventGoneRefusal } from "./errors";
import { eventTagLabel } from "./eventTag";
import { lostRoom, type RoomContext } from "./lostAccess";
import { NextStrip, useStripHeight } from "./NextStrip";
import { type NextEvent, nextTarget } from "./nextEvent";
import { type ListRow, PostList } from "./PostList";
import { PostMenuSheet } from "./PostMenuSheet";
import { PostRow, type PostView } from "./PostRow";
import { allowedActions } from "./postActions";
import { ReactorsSheet } from "./ReactorsSheet";
import { ReadOnlyBar } from "./ReadOnlyBar";
import { ReportSheet } from "./ReportSheet";
import { RoomHeader } from "./RoomHeader";
import { RoomInfoSheet } from "./RoomInfoSheet";
import { type TaggedEvent, takeHandedEvent } from "./roomBelow";
import { TypingLine } from "./TypingLine";
import { useAdultId } from "./useAdultId";
import { useChatLive } from "./useChatLive";
import { canHaveStrip, useRoomSchedule } from "./useNextEvent";
import { usePeople } from "./usePeople";
import { useRoomHeader } from "./useRoomHeader";
import { useRoomPosts } from "./useRoomPosts";
import { COMPOSER, REMOVE, ROOM } from "./wording";

const useStyles = makeStyles((t) => ({
  root: { flex: 1, backgroundColor: t.color.background },
  loading: { flex: 1, padding: t.space.lg },
  list: { flex: 1 },
  strip: {
    position: "absolute" as const,
    top: t.space.xs,
    left: t.space.md,
    right: t.space.md,
    zIndex: 1,
  },
  stack: {
    gap: t.space.sm,
    paddingHorizontal: t.space.lg,
    paddingVertical: t.space.xs,
  },
}));

type Pending = { item: OutgoingPost; tag: TaggedEvent | null; status: "sending" | "failed" };

/** What a `FocusRequest` points at. */
type FocusRequest = { kind: "post" | "removed"; id: string };

const findPerson = (people: ChatPeopleData | undefined, adultId: string) =>
  people
    ? [...people.coaches, ...people.admins, ...people.families].find((p) => p.adultId === adultId)
    : undefined;

/**
 * The room (spec US1 to US6; plan "Flows (app)"), the same screen in the Chat tab, the Admin stack (opened from the team page) and the Activity
 * stack (opened from a report). One owner for the screen's state: the header, the window of posts, pending sends, the open sheet, the reply
 * or edit in progress, who is typing.
 *
 * Focus on open: the admin banner (admin stack, an admin reading a room they're not in), else the post opened at (`at`), else the first
 * unread post (under "New messages"), else the newest post; never the keyboard. Lost access (a 404 from the header, the posts or the changes)
 * announces the sentence and leaves for the stack's root, once. The header is read again when the screen is focused again.
 */
/** The text size above which the room uses the platform font (023). */
export const CHAT_SYSTEM_FONT_ABOVE = 1.5;

export function RoomScreen({
  teamId,
  context,
  at,
  event,
}: {
  teamId: string;
  context: RoomContext;
  /** The event the next post is about (031): opened from an event page; the tag can be removed. */
  event?: TaggedEvent | undefined;
  /** Open around this post (a push, or Open in chat on a report). */
  at?: string | undefined;
}) {
  const styles = useStyles();
  const qc = useQueryClient();
  const adultId = useAdultId();
  const [viewerId] = useState(() => randomUUID());
  const { query: headerQuery, header, notFound } = useRoomHeader(teamId);
  const router = useRouter();
  const [tagged, setTagged] = useState<TaggedEvent | null>(event ?? null);
  // The last event a post was tagged with: a refused send puts it back.
  const lastTag = useRef<TaggedEvent | null>(event ?? null);
  // "Reply in the team chat" on an event opened from this room comes back here with the event (035 A5).
  useFocusEffect(
    useCallback(() => {
      const handed = takeHandedEvent(teamId);
      if (!handed) return;
      lastTag.current = handed;
      setTagged(handed);
    }, [teamId]),
  );

  const lost = useRef(false);
  const goLost = useCallback(() => {
    if (lost.current) return;
    lost.current = true;
    lostRoom(context);
  }, [context]);
  useEffect(() => {
    if (notFound) goLost();
  }, [notFound, goLost]);

  // The header of an earlier visit is still cached on a reopen; its first-unread mark is old (posts came in while the list was showing), so
  // the posts, read beside it, show only once the header read made on this open has answered: the "New messages" divider comes from the mark.
  const ready = header !== undefined && headerQuery.isFetchedAfterMount;
  const people = usePeople(teamId, ready);
  // Until the header answers, the name comes from the list the room was opened from, when the app has it (034).
  const listed = header
    ? undefined
    : qc.getQueryData<Awaited<ReturnType<typeof chatApi.rooms>>>(queryKeys.chatRooms);
  const listedName = [...(listed?.active ?? []), ...(listed?.archived ?? [])].find(
    (r) => r.teamId === teamId,
  )?.teamName;

  /* ---- read marks ---- */
  const sentByMe = useRef(false);
  const lastMarked = useRef<string | null>(null);
  const headerRef = useRef<ChatRoomHeader | undefined>(header);
  headerRef.current = header;
  const markThrough = useCallback(
    (cursor: string) => {
      const h = headerRef.current;
      if (!h || !(h.access === "member" || h.adminPosted || sentByMe.current)) return;
      if (lastMarked.current === cursor) return;
      lastMarked.current = cursor;
      chatApi
        .markRead(teamId, cursor)
        .then(() => {
          void qc.invalidateQueries({ queryKey: queryKeys.chatBadge });
          void qc.invalidateQueries({ queryKey: queryKeys.chatRooms });
        })
        .catch(() => {
          if (lastMarked.current === cursor) lastMarked.current = null;
        });
    },
    [teamId, qc],
  );

  /* ---- typing ---- */
  const [typing, setTyping] = useState<Map<string, number>>(new Map());
  const peopleRef = useRef(people.data);
  peopleRef.current = people.data;
  const onTyping = useCallback(
    (id: string, on: boolean) => {
      if (!on) {
        setTyping((m) => {
          if (!m.has(id)) return m;
          const next = new Map(m);
          next.delete(id);
          return next;
        });
        return;
      }
      if (id === adultId || !findPerson(peopleRef.current, id)) return;
      setTyping((m) => new Map(m).set(id, Date.now() + CHAT_TYPING_SHOW_MS));
    },
    [adultId],
  );
  const typingCount = typing.size;
  useEffect(() => {
    if (typingCount === 0) return;
    const timer = setInterval(() => {
      const now = Date.now();
      setTyping((m) => {
        const next = new Map([...m].filter(([, until]) => until > now));
        return next.size === m.size ? m : next;
      });
    }, 1_000);
    return () => clearInterval(timer);
  }, [typingCount]);

  /* ---- posts ---- */
  const posts = useRoomPosts({
    teamId,
    ready,
    at,
    firstUnread: header?.firstUnread ?? null,
    viewerId,
    onNotFound: goLost,
    onNewPosts: (added) => {
      setTyping((m) => {
        const next = new Map(m);
        for (const p of added) next.delete(p.sender.adultId);
        return next.size === m.size ? m : next;
      });
      const newest = added.at(-1);
      if (newest) markThrough(newest.cursor);
    },
  });
  const { refetch: refetchHeader } = headerQuery;
  const live = useChatLive({
    teamId,
    viewerId,
    enabled: ready,
    onChanged: posts.refreshChanges,
    onDenied: () => void refetchHeader(),
    onTyping,
  });

  // Read again on focus. The callback must stay the same function: `useFocusEffect` runs it again whenever its identity changes.
  const refresh = useCallback(() => {
    void refetchHeader();
  }, [refetchHeader]);
  useRefreshOnFocus(refresh);

  // The first page is in: a room that had something unread is read through its newest post (the divider stays for this visit).
  const initialMarked = useRef(false);
  const { status: postsStatus } = posts;
  const newestInWindow = posts.posts.at(-1);
  useEffect(() => {
    if (postsStatus !== "ready" || initialMarked.current) return;
    initialMarked.current = true;
    if (headerRef.current?.firstUnread != null && newestInWindow)
      markThrough(newestInWindow.cursor);
  }, [postsStatus, newestInWindow, markThrough]);

  /* ---- the Next strip and the children's marks (035): read after the messages, so they never hold them up ---- */
  const messagesIn = ready && postsStatus !== "loading";
  const { kids, next } = useRoomSchedule(teamId, header, messagesIn);
  const theme = useTheme();
  const stripHeight = useStripHeight();
  // The list always keeps the strip's space where one can be (`canHaveStrip`), so the messages being read never move when it comes or goes.
  const openEvent = (e: Pick<NextEvent, "id" | "childId">) => {
    const { href, otherTab } = nextTarget(e, teamId, context);
    if (otherTab) router.push(href as never, { withAnchor: true });
    else router.push(href as never);
  };
  // Whose page a message's event opens on (036 A5): a parent's child on the team (once read), the team's staff; undefined: no page.
  const kidId = kids[0]?.id;
  const cardChildId =
    header?.me.place === "team_staff" ? null : header?.me.place === "family" ? kidId : undefined;

  /* ---- focus, highlight, scroll ---- */
  const postRefs = useRef(new Map<string, unknown>());
  const removedRefs = useRef(new Map<string, unknown>());
  const titleNode = useRef<unknown>(null);
  const bannerNode = useRef<unknown>(null);
  const composerFocus = useRef(0);
  const [composerFocusNonce, setComposerFocusNonce] = useState(0);
  const [focusReq, setFocusReq] = useState<FocusRequest | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [scroll, setScroll] = useState<{ id: string } | null>(null);
  const highlightTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(highlightTimer.current), []);
  const refSetter = (map: { current: Map<string, unknown> }, id: string) => (node: unknown) => {
    if (node) map.current.set(id, node);
    else map.current.delete(id);
  };
  useEffect(() => {
    if (!focusReq || !posts.posts.some((p) => p.id === focusReq.id)) return;
    const node = (focusReq.kind === "post" ? postRefs : removedRefs).current.get(focusReq.id);
    if (node) {
      focusNode(node);
      setFocusReq(null);
    }
  }, [focusReq, posts.posts]);

  // Where focus lands on open, decided once when the first page is in.
  const [openTarget, setOpenTarget] = useState<string | null>(null);
  const [initialScrollId, setInitialScrollId] = useState<string | null>(null);
  // "3 new" (019 FR-004): the loaded posts from the divider to the newest that aren't mine or removed (as the server's unread count),
  // counted once on open (the divider stays for the visit). `null`: the first page didn't reach the newest post (more unread than one
  // page, 50), so the divider says "New messages".
  const [dividerCount, setDividerCount] = useState<number | null>(null);
  const { newerCursor } = posts;
  useEffect(() => {
    if (postsStatus !== "ready" || openTarget !== null) return;
    const list = posts.posts;
    const byAt = at ? list.find((p) => p.id === at) : undefined;
    const dividerAt = posts.divider ? list.findIndex((p) => p.cursor === posts.divider) : -1;
    const byDivider = dividerAt >= 0 ? list[dividerAt] : undefined;
    const target = byAt ?? byDivider ?? list.at(-1);
    setOpenTarget(target?.id ?? "empty");
    setInitialScrollId(byAt?.id ?? byDivider?.id ?? null);
    if (byDivider && newerCursor === null)
      setDividerCount(
        list.slice(dividerAt).filter((p) => !p.removed && p.sender.adultId !== adultId).length,
      );
  }, [postsStatus, openTarget, posts.posts, posts.divider, at, newerCursor, adultId]);

  const moderator = header?.access === "moderator";
  const bannerFirst = context === "admin" && moderator;
  const emptyRef = useRef<unknown>(null);
  const targetRef = useMemo(
    () => ({
      get current() {
        return openTarget === "empty"
          ? emptyRef.current
          : openTarget
            ? postRefs.current.get(openTarget)
            : null;
      },
    }),
    [openTarget],
  );
  const bannerRef = useMemo(
    () => ({
      get current() {
        return bannerNode.current;
      },
    }),
    [],
  );
  useFocusWhenReady(
    bannerFirst ? bannerRef : targetRef,
    bannerFirst ? header !== undefined : openTarget !== null,
  );

  const focusPost = (id: string) => focusNode(postRefs.current.get(id));
  const jump = async (postId: string) => {
    if (!(await posts.jumpTo(postId))) return;
    setHighlightId(postId);
    clearTimeout(highlightTimer.current);
    highlightTimer.current = setTimeout(() => setHighlightId(null), 1_500);
    setScroll({ id: postId });
    setFocusReq({ kind: "post", id: postId });
  };

  /* ---- what is open ---- */
  const [pending, setPending] = useState<Pending[]>([]);
  const [replyTo, setReplyTo] = useState<ChatPost | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [menuId, setMenuId] = useState<string | null>(null);
  const [whoId, setWhoId] = useState<string | null>(null);
  const [removeId, setRemoveId] = useState<string | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [reportId, setReportId] = useState<string | null>(null);
  // KeyboardAvoidingView measures its own frame against its parent, not the window; whatever sits above the frame
  // must be added, or the composer stays under the keyboard by that height (the clock's space is inside the frame, so it is counted).
  const frameRef = useRef<ComponentRef<typeof View>>(null);
  // Above the floating tab bar the composer keeps the bar's clearance; while the keyboard is up it sits right on the keyboard (the bar is under it or gone).
  const frameInsets = useFrameInsets(true);
  const keyboardShown = useKeyboardShown();
  const barClearance = keyboardShown ? 0 : frameInsets.contentBottom;
  const [topOffset, setTopOffset] = useState(0);
  const [infoOpen, setInfoOpen] = useState(false);
  const [mutedNow, setMutedNow] = useState<boolean | null>(null);
  const [muteError, setMuteError] = useState<string | null>(null);
  const [roomError, setRoomError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const restoreNonce = useRef(0);
  const [restore, setRestore] = useState<{ text: string; nonce: number; error?: string } | null>(
    null,
  );

  const byId = (id: string | null) => (id ? posts.posts.find((p) => p.id === id) : undefined);
  const menuPost = byId(menuId);
  const removePost = byId(removeId);
  const reportPost = byId(reportId);
  const editingPost = byId(editingId) ?? null;

  const readOnly = header?.readOnly === true;
  const canPost = header?.can.post === true && !readOnly;

  const refetchHeaderNow = () =>
    qc.invalidateQueries({ queryKey: queryKeys.chatRoom(teamId), exact: true });
  /** A refused write: the room turned read-only, or the post is gone (the header and changes will say), or a sentence. */
  const writeFailed = (e: unknown) => {
    if (isArchivedRefusal(e)) {
      announce(chatErrorMessage(e));
      void refetchHeaderNow();
    } else if (isApiError(e, "not_found")) {
      void refetchHeaderNow();
      void posts.refreshChanges();
    } else setRoomError(chatErrorMessage(e));
  };

  /* ---- sending ---- */
  const sendItem = async (item: OutgoingPost) => {
    try {
      const res = await chatApi.send(teamId, {
        postId: item.postId,
        text: item.text,
        quotePostId: item.quotePostId,
        mentionAdultIds: item.mentionAdultIds,
        ...(item.eventId ? { eventId: item.eventId } : null),
      });
      sentByMe.current = true;
      posts.upsert(res.post);
      setPending((p) => p.filter((x) => x.item.postId !== item.postId));
      if (posts.newerCursor !== null) void posts.goLatest();
      if (headerRef.current?.access === "moderator" && !headerRef.current.adminPosted)
        void refetchHeaderNow();
      void qc.invalidateQueries({ queryKey: queryKeys.chatRooms });
    } catch (e) {
      if (isApiError(e, "not_found")) {
        goLost();
        return;
      }
      const transient =
        isNetworkError(e) || (isApiError(e) && (e.status >= 500 || e.code === "rate_limited"));
      if (transient) {
        setPending((p) =>
          p.map((x) => (x.item.postId === item.postId ? { ...x, status: "failed" } : x)),
        );
        return;
      }
      // Refused for good: nothing was sent. The text goes back to the composer; a closed room turns read-only in place.
      setPending((p) => p.filter((x) => x.item.postId !== item.postId));
      const eventGone = isEventGoneRefusal(e);
      if (!eventGone && item.eventId && item.eventId === lastTag.current?.id)
        setTagged(lastTag.current);
      if (eventGone) {
        // The text stays, the tag goes: the event no longer exists.
        setRestore({ text: item.text, nonce: ++restoreNonce.current });
        setNotice(COMPOSER.eventGone);
      } else if (isArchivedRefusal(e)) {
        setRestore({ text: item.text, nonce: ++restoreNonce.current });
        void refetchHeaderNow();
      } else
        setRestore({ text: item.text, nonce: ++restoreNonce.current, error: chatErrorMessage(e) });
    }
  };
  const send = (sent: OutgoingPost) => {
    const item = tagged ? { ...sent, eventId: tagged.id } : sent;
    setTagged(null);
    setNotice(null);
    setRoomError(null);
    setPending((p) => [...p, { item, tag: tagged, status: "sending" }]);
    void sendItem(item);
  };
  const retry = (item: OutgoingPost) => {
    setPending((p) =>
      p.map((x) => (x.item.postId === item.postId ? { ...x, status: "sending" } : x)),
    );
    void sendItem(item);
  };
  const saveEdit = async (post: ChatPost, text: string, mentionAdultIds: string[]) => {
    try {
      const res = await chatApi.edit(post.id, {
        expectedVersion: post.version,
        text,
        mentionAdultIds,
      });
      posts.upsert(res.post);
    } catch (e) {
      if (isApiError(e, "edit_conflict") || isApiError(e, "chat_post_removed"))
        void posts.refreshChanges();
      else if (isArchivedRefusal(e)) void refetchHeaderNow();
      else if (isApiError(e, "not_found")) void refetchHeaderNow();
      throw e;
    }
  };

  /* ---- post actions ---- */
  const react = async (post: ChatPost, emoji: ChatEmoji, mine: boolean) => {
    try {
      const res = await chatApi.react(post.id, emoji, !mine);
      posts.upsert(res.post);
      setRoomError(null);
    } catch (e) {
      writeFailed(e);
    }
  };
  const closeMenu = (id: string | null) => {
    setMenuId(null);
    if (id) focusPost(id);
  };
  const onMenuAction = (
    post: ChatPost,
    name: "reply" | "react" | "edit" | "copy" | "remove" | "report",
  ) => {
    if (name === "react") {
      setMenuId(post.id);
      return;
    }
    setMenuId(null);
    if (name === "reply") {
      setEditingId(null);
      setReplyTo(post);
      setComposerFocusNonce(++composerFocus.current);
    } else if (name === "edit") {
      setReplyTo(null);
      setEditingId(post.id);
      setComposerFocusNonce(++composerFocus.current);
    } else if (name === "copy") {
      if (post.text !== null) void Clipboard.setStringAsync(post.text);
      focusPost(post.id);
    } else if (name === "remove") {
      setRemoveError(null);
      setRemoveId(post.id);
    } else if (name === "report") setReportId(post.id);
  };
  const confirmRemove = async () => {
    if (!removePost) return;
    setRemoveBusy(true);
    setRemoveError(null);
    try {
      const res = await chatApi.remove(removePost.id);
      posts.upsert(res.post);
      setRemoveId(null);
      announce(ROOM.removedAnnounce);
      setFocusReq({ kind: "removed", id: removePost.id });
    } catch (e) {
      if (isArchivedRefusal(e) || isApiError(e, "not_found")) {
        setRemoveId(null);
        writeFailed(e);
      } else setRemoveError(chatErrorMessage(e));
    } finally {
      setRemoveBusy(false);
    }
  };
  const submitReport = async (id: string, report: string, note: string | null) => {
    await chatApi.report(id, { reportId: report, note });
    setReportId(null);
    announce(ROOM.reportedAnnounce);
    setNotice(ROOM.reported);
    focusPost(id);
  };
  const toggleMute = async (next: boolean) => {
    // One call at a time: a second tap while the first is in flight would clear its pending state early.
    if (mutedNow !== null) return;
    setMutedNow(next);
    setMuteError(null);
    try {
      await chatApi.mute(teamId, next);
      qc.setQueryData<ChatRoomHeader>(queryKeys.chatRoom(teamId), (h) =>
        h ? { ...h, muted: next } : h,
      );
      void qc.invalidateQueries({ queryKey: queryKeys.chatBadge });
      void qc.invalidateQueries({ queryKey: queryKeys.chatRooms });
    } catch (e) {
      setMuteError(chatErrorMessage(e));
    } finally {
      setMutedNow(null);
    }
  };

  /* ---- what is drawn ---- */
  const windowIds = new Set(posts.posts.map((p) => p.id));
  const names = [...typing.keys()].flatMap((id) => {
    const p = findPerson(people.data, id);
    return p ? [p.name] : [];
  });

  const meName = adultId ? (findPerson(people.data, adultId)?.name ?? "You") : "You";
  const pendingViews: PostView[] = pending
    .filter((p) => !windowIds.has(p.item.postId))
    .map((p) => ({
      pending: p.status,
      tag: p.tag,
      post: {
        id: p.item.postId,
        cursor: "",
        version: 1,
        sender: {
          adultId: adultId ?? "",
          name: meName,
          place: header?.me.place ?? "family",
          tag: header?.me.tag ?? null,
        },
        at: new Date(Date.now()).toISOString(),
        localDate: header?.today ?? "",
        localTime: "00:00",
        text: p.item.text,
        removed: false,
        edited: false,
        quote: p.item.quote,
        mentions: [],
        reactions: [],
        editableUntil: null,
        can: { edit: false, remove: false, report: false, react: false },
        reportedByMe: false,
        event: null,
      } satisfies ChatPost,
    }));
  const views: PostView[] = [...posts.posts.map((post) => ({ post })), ...pendingViews];
  const startsGroup = groupPosts(views.map((v) => v.post)).map((g) => g.startsGroup);
  const now = Date.now();
  const rows: ListRow[] = [];
  let prevDate: string | null = null;
  views.forEach((v, i) => {
    const p = v.post;
    if (p.localDate !== prevDate) {
      rows.push({ kind: "day", date: p.localDate });
      prevDate = p.localDate;
    }
    const dividerHere =
      posts.divider !== null && v.pending === undefined && p.cursor === posts.divider;
    if (dividerHere) rows.push({ kind: "divider", count: dividerCount });
    rows.push({
      kind: "post",
      id: p.id,
      node: (
        <PostRow
          view={v}
          startsGroup={(startsGroup[i] ?? true) || dividerHere}
          actions={allowedActions(p, { readOnly, canPost, now })}
          readOnly={readOnly}
          highlighted={highlightId === p.id}
          postRef={refSetter(postRefs, p.id)}
          removedRef={refSetter(removedRefs, p.id)}
          onMenu={() => setMenuId(p.id)}
          onAction={(name) => onMenuAction(p, name)}
          onJump={(id) => void jump(id)}
          inRoom={header?.access === "member"}
          onEvent={
            p.event && cardChildId !== undefined
              ? () => p.event && openEvent({ id: p.event.id, childId: cardChildId })
              : undefined
          }
          onToggle={(emoji, mine) => void react(p, emoji, mine)}
          onWho={() => setWhoId(p.id)}
          onRetry={() => {
            const item = pending.find((x) => x.item.postId === p.id)?.item;
            if (item) retry(item);
          }}
        />
      ),
    });
  });

  const archivedBy = header?.season.archived ? "season" : "team";
  return (
    <View
      ref={frameRef}
      style={[styles.root, { paddingTop: frameInsets.top }]}
      collapsable={false}
      testID="chat-room-frame"
      onLayout={() => frameRef.current?.measureInWindow((_x, y) => setTopOffset(y))}
    >
      <KeyboardAvoidingView
        style={styles.root}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        keyboardVerticalOffset={topOffset}
        testID="chat-room"
      >
        {/* On iOS 26 a rightward swipe anywhere pops the screen; the post's swipe-to-reply needs it, so Back by swipe is limited to the left edge. */}
        <Stack.Screen options={{ gestureResponseDistance: { end: 30 } }} />
        {/* 019 FR-005: every text of the room stops at 2x (release blocker 28: at 3x one post was taller than the list on an iPhone SE).
            The composer's field keeps its own 3x (MessageField sets it); the sheets below are outside the cap. */}
        {/* 023: above 1.5x text the room draws in the iPhone's font; Inter's wider letters would push a post past an SE's list (user 2026-12-12). */}
        <SystemFontAbove scale={CHAT_SYSTEM_FONT_ABOVE}>
          <MaxFontScaleContext.Provider value={ROW_MAX_FONT_SCALE}>
            <RoomHeader
              name={header?.team.name ?? listedName ?? null}
              loading={header === undefined}
              people={people.data}
              kids={kids}
              titleRef={(node) => {
                titleNode.current = node;
              }}
              onBack={() => router.back()}
              onInfo={() => setInfoOpen(true)}
            />
            {moderator ? (
              <AdminBanner
                bannerRef={(node) => {
                  bannerNode.current = node;
                }}
              />
            ) : null}
            {(headerQuery.isError && !notFound) || posts.status === "error" ? (
              <View style={styles.stack}>
                <LoadError
                  error={headerQuery.isError ? headerQuery.error : posts.error}
                  onRetry={() => {
                    if (headerQuery.isError) void headerQuery.refetch();
                    if (posts.status === "error") posts.retry();
                  }}
                />
              </View>
            ) : null}
            {posts.status === "loading" && (header || !headerQuery.isError) ? (
              <View style={styles.loading} testID="chat-room-loading">
                <Placeholder />
              </View>
            ) : null}
            {header && posts.status === "ready" ? (
              <View style={styles.list}>
                {next ? (
                  <View style={styles.strip}>
                    <NextStrip event={next} onPress={() => openEvent(next)} />
                  </View>
                ) : null}
                <PostList
                  topInset={canHaveStrip(header) ? stripHeight + theme.space.sm * 2 : 0}
                  rows={rows}
                  today={header.today}
                  initialId={initialScrollId}
                  scrollRequest={scroll}
                  hasOlder={posts.olderCursor !== null}
                  loadingOlder={posts.loadingOlder}
                  onOlder={() => void posts.loadOlder()}
                  hasNewer={posts.newerCursor !== null}
                  onNewer={() => void posts.loadNewer()}
                  empty={views.length === 0}
                  emptyRef={(node) => {
                    emptyRef.current = node;
                  }}
                />
              </View>
            ) : null}
            {roomError ? (
              <View style={styles.stack}>
                <AlertText message={roomError} testID="chat-room-error" />
              </View>
            ) : null}
            {notice ? (
              <View style={styles.stack}>
                <Text tone="muted" testID="chat-room-notice">
                  {notice}
                </Text>
              </View>
            ) : null}
            <View style={styles.stack}>
              <TypingLine names={names} />
            </View>
            <View style={{ paddingBottom: barClearance }}>
              {header && readOnly ? <ReadOnlyBar team={archivedBy === "team"} /> : null}
              {/* Not while the first page loads: a message sent then would have no list to show in (034). */}
              {header && !readOnly && header.can.post && posts.status !== "loading" ? (
                <Composer
                  teamId={teamId}
                  adultId={adultId}
                  people={people.data}
                  replyTo={replyTo}
                  onStopReply={() => setReplyTo(null)}
                  editing={editingPost}
                  onCancelEdit={() => setEditingId(null)}
                  onSend={send}
                  onSaveEdit={saveEdit}
                  onTyping={live.sendTyping}
                  onTypingStop={live.sendTypingStop}
                  restore={restore}
                  focusNonce={composerFocusNonce}
                  eventTag={
                    tagged
                      ? {
                          label: eventTagLabel(tagged, header?.today ?? ""),
                          onRemove: () => setTagged(null),
                        }
                      : null
                  }
                />
              ) : null}
            </View>
          </MaxFontScaleContext.Provider>
        </SystemFontAbove>
        {menuPost ? (
          <PostMenuSheet
            post={menuPost}
            actions={allowedActions(menuPost, { readOnly, canPost, now })}
            onReact={(emoji) => {
              const mine = menuPost.reactions.find((r) => r.emoji === emoji)?.mine ?? false;
              closeMenu(menuPost.id);
              void react(menuPost, emoji, mine);
            }}
            onAction={(name) => onMenuAction(menuPost, name)}
            onClose={() => closeMenu(menuPost.id)}
          />
        ) : null}
        {whoId ? (
          <ReactorsSheet
            postId={whoId}
            onClose={() => {
              const id = whoId;
              setWhoId(null);
              focusPost(id);
            }}
          />
        ) : null}
        {removePost ? (
          <ConfirmDialog
            visible
            testIDPrefix="chat-remove"
            title={REMOVE.question}
            {...(removePost.sender.adultId !== adultId ? { message: REMOVE.everyone } : null)}
            confirmLabel={REMOVE.confirm}
            cancelLabel={REMOVE.cancel}
            destructive
            confirmDisabled={removeBusy}
            error={removeError}
            onConfirm={() => void confirmRemove()}
            onCancel={() => {
              setRemoveId(null);
              focusPost(removePost.id);
            }}
          />
        ) : null}
        {reportPost && header ? (
          <ReportSheet
            orgName={header.org.name}
            onSubmit={(report, note) => submitReport(reportPost.id, report, note)}
            onCancel={() => {
              setReportId(null);
              focusPost(reportPost.id);
            }}
          />
        ) : null}
        {infoOpen && header ? (
          <RoomInfoSheet
            header={header}
            people={people.data}
            muted={mutedNow ?? header.muted}
            error={muteError}
            onMute={(next) => void toggleMute(next)}
            onClose={() => {
              setInfoOpen(false);
              setMuteError(null);
              focusNode(titleNode.current);
            }}
          />
        ) : null}
      </KeyboardAvoidingView>
    </View>
  );
}
