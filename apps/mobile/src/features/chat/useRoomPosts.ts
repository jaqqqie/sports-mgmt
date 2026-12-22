import type { ChatPost } from "@sm/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { retryTransient } from "@/features/common/errors";
import { chatApi } from "./chatApi";

/** One contiguous window of the room's posts, oldest first (contracts "ChatPostsPage / ChatChanges / ChatPost" path). */
type Window = { posts: ChatPost[]; olderCursor: string | null; newerCursor: string | null };

/** A post's change reaches the quotes of it elsewhere in the window (a removed post's quotes read "Message removed"; an edit shows). */
function withQuotes(posts: ChatPost[], changed: ChatPost): ChatPost[] {
  return posts.map((p) =>
    p.quote?.postId === changed.id
      ? {
          ...p,
          quote: {
            ...p.quote,
            removed: changed.removed,
            text: changed.removed ? null : changed.text,
          },
        }
      : p,
  );
}

/** A post's `seq`, read from its cursor (base64url of `{"v":1,"s":"<seq>"}`); NaN when the cursor isn't one. */
export function seqOf(cursor: string): number {
  try {
    const b64 = cursor.replace(/-/g, "+").replace(/_/g, "/");
    const parsed = JSON.parse(atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, "="))) as {
      s?: unknown;
    };
    return Number(parsed.s);
  } catch {
    return Number.NaN;
  }
}

/** `post` placed by seq among `posts` (oldest first); at the end when either seq can't be read. */
function insertBySeq(posts: ChatPost[], post: ChatPost): ChatPost[] {
  const seq = seqOf(post.cursor);
  if (Number.isNaN(seq)) return [...posts, post];
  const at = posts.findIndex((x) => seqOf(x.cursor) > seq);
  return at < 0 ? [...posts, post] : [...posts.slice(0, at), post, ...posts.slice(at)];
}

type FirstPage = Awaited<ReturnType<typeof chatApi.posts>>;

/** The header names a first unread post that is newer than everything on the page: the page was read just before that post came in. */
function missesUnread(page: FirstPage, firstUnread: string | null): boolean {
  if (firstUnread === null || page.newerCursor !== null) return false;
  const last = page.posts.at(-1);
  return last === undefined || seqOf(last.cursor) < seqOf(firstUnread);
}

export type RoomPosts = {
  status: "loading" | "ready" | "error";
  error: unknown;
  posts: ChatPost[];
  olderCursor: string | null;
  newerCursor: string | null;
  loadingOlder: boolean;
  /** The first unread post's cursor when the room was opened (the divider), `null` for none or when opened at a post. */
  divider: string | null;
  loadOlder: () => Promise<void>;
  /** The next page after the window's end ("New messages ↓"). */
  loadNewer: () => Promise<void>;
  /** The window's end becomes the room's newest post. */
  goLatest: () => Promise<void>;
  /** Make `postId` part of the window (loading the page around it when it is older); false when it can't be found. */
  jumpTo: (postId: string) => Promise<boolean>;
  /** A command's answer (send, edit, remove, react): replaces the post by id, or appends it when the window ends at the newest post. */
  upsert: (post: ChatPost) => void;
  /** Fetch what changed since the last read; merges by id (contracts: replace by id, append new ones only at the room's end). */
  refreshChanges: () => Promise<void>;
  retry: () => void;
};

/**
 * The room's posts: one window of pages, merged with `changes` by id. The first page is anchored at the first unread post, or around a
 * post (`at`, from a push or the report page). It is asked for at once, beside the header, and held until the header has answered (034):
 * the divider and the read mark come from the header's first-unread mark. A 404 is lost access (`onNotFound`). New posts from `changes` (not those already in the window) are reported to `onNewPosts`.
 */
export function useRoomPosts(opts: {
  teamId: string;
  /** The room's header has answered on this open: its `firstUnread` is current and the first page can show. */
  ready: boolean;
  at: string | undefined;
  firstUnread: string | null;
  viewerId: string;
  onNotFound: () => void;
  onNewPosts: (posts: ChatPost[]) => void;
}): RoomPosts {
  const { teamId, ready, at, firstUnread, viewerId } = opts;
  const qc = useQueryClient();
  const [status, setStatus] = useState<RoomPosts["status"]>("loading");
  const [error, setError] = useState<unknown>(null);
  const [win, setWin] = useState<Window | null>(null);
  const [divider, setDivider] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const winRef = useRef<Window | null>(null);
  const cursor = useRef<string | null>(null);
  const alive = useRef(true);
  const cb = useRef(opts);
  cb.current = opts;
  const loadingOlderRef = useRef(false);
  const loadingNewerRef = useRef(false);
  const loadingRef = useRef(false);
  /** Changes to posts of the older page being read right now: that page may have been read before them. */
  const skipped = useRef(new Map<string, ChatPost>());
  const [firstPage, setFirstPage] = useState<FirstPage | null>(null);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const put = useCallback((next: Window) => {
    winRef.current = next;
    setWin(next);
  }, []);

  const fail = useCallback((e: unknown): void => {
    if (!alive.current) return;
    if (isApiError(e, "not_found")) cb.current.onNotFound();
    else {
      setError(e);
      setStatus((s) => (s === "ready" ? s : "error"));
    }
  }, []);

  const load = useCallback(async () => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    setStatus("loading");
    setError(null);
    try {
      // Through the query client for the header's own rules: one retry of a transient failure, and a wait while offline. Not kept.
      const page = await qc.fetchQuery({
        queryKey: [...queryKeys.chatRoom(teamId), "first-page", viewerId, at ?? null],
        queryFn: async (): Promise<FirstPage> => {
          try {
            return await chatApi.posts(teamId, at ? { around: at } : { anchor: "unread" });
          } catch (e) {
            // A post that isn't in this room (a stale push): open the room at its first unread post instead.
            if (at && isApiError(e, "validation_failed"))
              return chatApi.posts(teamId, { anchor: "unread" });
            throw e;
          }
        },
        retry: retryTransient,
        staleTime: 0,
        gcTime: 0,
      });
      if (!alive.current) return;
      setFirstPage(page);
    } catch (e) {
      fail(e);
    } finally {
      loadingRef.current = false;
    }
  }, [qc, teamId, viewerId, at, fail]);

  useEffect(() => {
    if (teamId !== "" && winRef.current === null) void load();
  }, [teamId, load]);

  const loadOlder = useCallback(async () => {
    const cur = winRef.current;
    if (!cur?.olderCursor || loadingOlderRef.current) return;
    loadingOlderRef.current = true;
    skipped.current.clear();
    setLoadingOlder(true);
    try {
      const page = await chatApi.posts(teamId, { before: cur.olderCursor });
      if (!alive.current) return;
      const now = winRef.current ?? cur;
      put({
        ...now,
        posts: [...page.posts.map((p) => skipped.current.get(p.id) ?? p), ...now.posts],
        olderCursor: page.olderCursor,
      });
    } catch (e) {
      fail(e);
    } finally {
      loadingOlderRef.current = false;
      if (alive.current) setLoadingOlder(false);
    }
  }, [teamId, put, fail]);

  const loadNewer = useCallback(async () => {
    const cur = winRef.current;
    if (!cur?.newerCursor || loadingNewerRef.current) return;
    loadingNewerRef.current = true;
    try {
      const page = await chatApi.posts(teamId, { after: cur.newerCursor });
      if (!alive.current) return;
      const now = winRef.current ?? cur;
      put({ ...now, posts: [...now.posts, ...page.posts], newerCursor: page.newerCursor });
    } catch (e) {
      fail(e);
    } finally {
      loadingNewerRef.current = false;
    }
  }, [teamId, put, fail]);

  const goLatest = useCallback(async () => {
    try {
      const page = await chatApi.posts(teamId, { anchor: "latest" });
      if (!alive.current) return;
      put({ posts: page.posts, olderCursor: page.olderCursor, newerCursor: page.newerCursor });
    } catch (e) {
      fail(e);
    }
  }, [teamId, put, fail]);

  const jumpTo = useCallback(
    async (postId: string): Promise<boolean> => {
      if (winRef.current?.posts.some((p) => p.id === postId)) return true;
      try {
        const page = await chatApi.posts(teamId, { around: postId });
        if (!alive.current) return false;
        put({ posts: page.posts, olderCursor: page.olderCursor, newerCursor: page.newerCursor });
        return page.posts.some((p) => p.id === postId);
      } catch (e) {
        if (!isApiError(e, "validation_failed")) fail(e);
        return false;
      }
    },
    [teamId, put, fail],
  );

  /** Merge posts into the window, kept ordered by seq (a `changes` page may list a post before an older one); returns the ones that were new to it. */
  const merge = useCallback(
    (changed: ChatPost[]): ChatPost[] => {
      const cur = winRef.current;
      if (!cur) return [];
      let posts = cur.posts;
      const added: ChatPost[] = [];
      // Older than the window while earlier posts are not loaded: it comes with its own page (036; an event's change moves old posts).
      const oldest = cur.olderCursor === null ? undefined : cur.posts[0];
      const unloaded = (p: ChatPost) =>
        oldest !== undefined && seqOf(p.cursor) < seqOf(oldest.cursor);
      for (const p of changed) {
        const i = posts.findIndex((x) => x.id === p.id);
        if (i >= 0) posts = withQuotes([...posts.slice(0, i), p, ...posts.slice(i + 1)], p);
        else if (cur.newerCursor === null && !unloaded(p)) {
          posts = insertBySeq(posts, p);
          added.push(p);
        } else if (loadingOlderRef.current) skipped.current.set(p.id, p);
      }
      put({ ...cur, posts });
      return added;
    },
    [put],
  );

  const upsert = useCallback(
    (post: ChatPost) => {
      const added = merge([post]);
      if (added.length > 0) cb.current.onNewPosts(added);
    },
    [merge],
  );

  const running = useRef(false);
  const again = useRef(false);
  const refreshChanges = useCallback(async () => {
    if (cursor.current === null) return;
    if (running.current) {
      again.current = true;
      return;
    }
    running.current = true;
    try {
      do {
        again.current = false;
        let more = true;
        while (more && cursor.current !== null) {
          const res = await chatApi.changes(teamId, cursor.current, viewerId);
          if (!alive.current) return;
          cursor.current = res.next;
          const added = merge(res.posts);
          if (added.length > 0) cb.current.onNewPosts(added);
          more = res.more;
        }
      } while (again.current);
    } catch (e) {
      fail(e);
    } finally {
      running.current = false;
    }
  }, [teamId, viewerId, merge, fail]);

  // Both answers are in, in whichever order: the page becomes the window. It may have been read before the header, so what changed since is
  // read at once; when the header's first unread post is itself newer than the page, the room waits for that read and opens at the post.
  useEffect(() => {
    if (!ready || firstPage === null || winRef.current !== null) return;
    cursor.current = firstPage.changesCursor;
    setDivider(at ? null : firstUnread);
    put({
      posts: firstPage.posts,
      olderCursor: firstPage.olderCursor,
      newerCursor: firstPage.newerCursor,
    });
    const caughtUp = refreshChanges();
    if (at || !missesUnread(firstPage, firstUnread)) setStatus("ready");
    else
      void caughtUp.then(() => {
        if (alive.current) setStatus("ready"); // a failed catch-up still shows the page
      });
  }, [ready, firstPage, firstUnread, at, put, refreshChanges]);

  const retry = useCallback(() => {
    if (winRef.current === null) void load();
  }, [load]);

  return {
    status,
    error,
    posts: win?.posts ?? [],
    olderCursor: win?.olderCursor ?? null,
    newerCursor: win?.newerCursor ?? null,
    loadingOlder,
    divider,
    loadOlder,
    loadNewer,
    goLatest,
    jumpTo,
    upsert,
    refreshChanges,
    retry,
  };
}
