import {
  ChatChangesQuery,
  ChatConsentAsksQuery,
  ChatEventPostsParams,
  ChatEventPostsQuery,
  ChatPostParams,
  ChatPostsQuery,
  ChatReactionParams,
  ChatRoomParams,
  EditChatPostRequest,
  MarkChatReadRequest,
  RemoveChatPostRequest,
  ReportChatPostRequest,
  SendChatPostRequest,
  SetChatMuteRequest,
} from "@sm/contracts";
import type { Context } from "hono";
import { Hono } from "hono";
import type { z } from "zod";
import type { AppEnv } from "../context.js";
import { asCaller } from "../db/as-user.js";
import {
  chatBadge,
  chatChanges,
  chatConsentAsks,
  chatEventPosts,
  chatPeople,
  chatPostRoom,
  chatPostsPage,
  chatReactors,
  chatRoomHeader,
  chatRooms,
  editChatPost,
  markChatRead,
  removeChatPost,
  reportChatPost,
  requireChatPostRoom,
  requireChatRoom,
  sendChatPost,
  setChatMute,
  setChatReaction,
} from "../db/queries/chat.js";
import { decodeChatCursor } from "../db/queries/chat-cursor.js";
import type { AppDeps } from "../deps.js";
import { ApiProblem, parseJson, parseWith } from "../middleware/errors.js";
import { withChatConflict } from "./withConflict.js";

/**
 * zod issues -> `{ "<field path>": "<reason>" }` for the chat bodies: the contract's own `custom` issues carry the reason
 * ("required", "too_long") in their message, and a note or text over its limit is "too_long". Reasons only, never values (FR-028).
 */
function chatFields(error: z.ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    // More than CHAT_MENTIONS_MAX mentions is `fields.mentions = "too_many"` (contract), not a field of the body's name.
    const tooManyMentions = issue.code === "too_big" && issue.path[0] === "mentionAdultIds";
    const key = tooManyMentions ? "mentions" : issue.path.length > 0 ? issue.path.join(".") : "_";
    if (key in fields) continue;
    fields[key] = tooManyMentions
      ? "too_many"
      : issue.code === "custom"
        ? issue.message
        : issue.code === "too_big"
          ? "too_long"
          : issue.code;
  }
  return fields;
}

const parseChat = <S extends z.ZodType>(schema: S, raw: unknown): z.output<S> =>
  parseWith(schema, raw, chatFields);
const chatJson = <S extends z.ZodType>(c: Context, schema: S): Promise<z.output<S>> =>
  parseJson(c, schema, chatFields);

/**
 * contracts/api.md (012) "Endpoints": the chat routes. Role-agnostic: the database decides who may read, post and moderate
 * (`app.chat_room_access` and the commands). Profile gate only; no route takes a role. Texts, notes and names are never logged.
 */
export function chatRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get("/chat/badge", async (c) => c.json(await asCaller(deps.sql, c, (tx) => chatBadge(tx))));

  app.get("/chat/rooms", async (c) => c.json(await asCaller(deps.sql, c, (tx) => chatRooms(tx))));

  app.get("/chat/consent-asks", async (c) => {
    const q = parseChat(ChatConsentAsksQuery, c.req.query());
    return c.json(await asCaller(deps.sql, c, (tx) => chatConsentAsks(tx, q.installationId)));
  });

  app.get("/chat/rooms/:teamId", async (c) => {
    const { teamId } = parseChat(ChatRoomParams, c.req.param());
    return c.json(
      await asCaller(deps.sql, c, async (tx) => {
        await requireChatRoom(tx, teamId);
        const header = await chatRoomHeader(tx, teamId);
        if (!header) throw ApiProblem.of("not_found");
        return header;
      }),
    );
  });

  app.get("/chat/rooms/:teamId/posts", async (c) => {
    const { teamId } = parseChat(ChatRoomParams, c.req.param());
    const raw = c.req.query();
    // A cursor is decoded first: garbage of the right length is `fields.cursor = invalid_cursor`, not a format error.
    const before = raw.before === undefined ? null : decodeChatCursor(raw.before, "s");
    const after = raw.after === undefined ? null : decodeChatCursor(raw.after, "s");
    const q = parseChat(ChatPostsQuery, raw);
    const none = [q.before, q.after, q.around, q.anchor].every((v) => v === undefined);
    return c.json(
      await asCaller(deps.sql, c, async (tx) => {
        await requireChatRoom(tx, teamId);
        return chatPostsPage(tx, teamId, {
          before,
          after,
          around: q.around ?? null,
          anchor: none ? "unread" : (q.anchor ?? null),
          limit: q.limit ?? null,
        });
      }),
    );
  });

  app.get("/chat/rooms/:teamId/events/:eventId/posts", async (c) => {
    const { teamId, eventId } = parseChat(ChatEventPostsParams, c.req.param());
    const q = parseChat(ChatEventPostsQuery, c.req.query());
    return c.json(
      await asCaller(deps.sql, c, async (tx) => {
        await requireChatRoom(tx, teamId);
        return chatEventPosts(tx, teamId, eventId, q.limit ?? 3);
      }),
    );
  });

  app.get("/chat/rooms/:teamId/people", async (c) => {
    const { teamId } = parseChat(ChatRoomParams, c.req.param());
    return c.json(
      await asCaller(deps.sql, c, async (tx) => {
        await requireChatRoom(tx, teamId);
        return chatPeople(tx, teamId);
      }),
    );
  });

  app.post("/chat/rooms/:teamId/posts", async (c) => {
    const { teamId } = parseChat(ChatRoomParams, c.req.param());
    const body = await chatJson(c, SendChatPostRequest);
    const out = await asCaller(deps.sql, c, async (tx) => {
      await requireChatRoom(tx, teamId);
      return sendChatPost(tx, teamId, body);
    });
    deps.kickDispatcher();
    return c.json(out, out.replayed ? 200 : 201);
  });

  app.post("/chat/rooms/:teamId/read", async (c) => {
    const { teamId } = parseChat(ChatRoomParams, c.req.param());
    const body = await chatJson(c, MarkChatReadRequest);
    let seq: string;
    try {
      seq = decodeChatCursor(body.through, "s");
    } catch {
      throw ApiProblem.of("validation_failed", { fields: { through: "invalid" } });
    }
    await asCaller(deps.sql, c, async (tx) => {
      await requireChatRoom(tx, teamId);
      await markChatRead(tx, teamId, seq);
    });
    return c.body(null, 204);
  });

  app.put("/chat/rooms/:teamId/mute", async (c) => {
    const { teamId } = parseChat(ChatRoomParams, c.req.param());
    const body = await chatJson(c, SetChatMuteRequest);
    await asCaller(deps.sql, c, async (tx) => {
      await requireChatRoom(tx, teamId);
      await setChatMute(tx, teamId, body.muted);
    });
    return c.body(null, 204);
  });

  app.patch("/chat/posts/:postId", async (c) => {
    const { postId } = parseChat(ChatPostParams, c.req.param());
    const body = await chatJson(c, EditChatPostRequest);
    const post = await withChatConflict(deps, c, async (tx) => {
      await requireChatPostRoom(tx, postId);
      return editChatPost(tx, postId, body.expectedVersion, body.text, body.mentionAdultIds);
    });
    deps.kickDispatcher();
    return c.json({ post, replayed: false });
  });

  app.post("/chat/posts/:postId/remove", async (c) => {
    const { postId } = parseChat(ChatPostParams, c.req.param());
    const body = await chatJson(c, RemoveChatPostRequest);
    const post = await asCaller(deps.sql, c, async (tx) => {
      await requireChatPostRoom(tx, postId);
      return removeChatPost(tx, postId, body.reportId ?? null);
    });
    return c.json({ post, replayed: false });
  });

  for (const [method, on] of [
    ["put", true],
    ["delete", false],
  ] as const) {
    app[method]("/chat/posts/:postId/reactions/:emoji", async (c) => {
      const { postId, emoji } = parseChat(ChatReactionParams, c.req.param());
      const post = await asCaller(deps.sql, c, async (tx) => {
        await requireChatPostRoom(tx, postId);
        return setChatReaction(tx, postId, emoji, on);
      });
      return c.json({ post, replayed: false });
    });
  }

  app.get("/chat/posts/:postId/reactions", async (c) => {
    const { postId } = parseChat(ChatPostParams, c.req.param());
    return c.json(
      await asCaller(deps.sql, c, async (tx) => {
        await requireChatPostRoom(tx, postId);
        return chatReactors(tx, postId);
      }),
    );
  });

  app.post("/chat/posts/:postId/report", async (c) => {
    const { postId } = parseChat(ChatPostParams, c.req.param());
    const body = await chatJson(c, ReportChatPostRequest);
    const out = await asCaller(deps.sql, c, async (tx) => {
      await requireChatPostRoom(tx, postId);
      return reportChatPost(tx, postId, body.reportId, body.note);
    });
    deps.kickDispatcher();
    return c.json(out, out.replayed ? 200 : 201);
  });

  /** The push resolver: the one route that skips the gate's 403 step (it returns only the team id to a holder of the permission). */
  app.get("/chat/posts/:postId/room", async (c) => {
    const { postId } = parseChat(ChatPostParams, c.req.param());
    const teamId = await asCaller(deps.sql, c, (tx) => chatPostRoom(tx, postId));
    if (teamId === null) throw ApiProblem.of("not_found");
    return c.json({ teamId });
  });

  app.get("/chat/rooms/:teamId/changes", async (c) => {
    const { teamId } = parseChat(ChatRoomParams, c.req.param());
    const raw = c.req.query();
    const since = raw.since === undefined ? null : decodeChatCursor(raw.since, "r");
    const q = parseChat(ChatChangesQuery, raw);
    return c.json(
      await asCaller(deps.sql, c, async (tx) => {
        await requireChatRoom(tx, teamId);
        return chatChanges(tx, teamId, since ?? "0", q.viewer);
      }),
    );
  });

  return app;
}
