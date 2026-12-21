import {
  ChatBadge,
  ChatChanges,
  ChatConsentAsks,
  type ChatEmoji,
  ChatEventPosts,
  ChatPeople,
  ChatPostResponse,
  ChatPostRoom,
  ChatPostsPage,
  ChatReactors,
  ChatReportDetail,
  ChatReportVersion,
  ChatRoomHeader,
  ChatRoomsResponse,
  ReportChatPostResponse,
} from "@sm/contracts";
import { request } from "@/api/client";

const enc = encodeURIComponent;

/** A zod schema, structurally (the mobile app has no direct zod dependency; client.ts does the same). */
type Schema<T> = {
  safeParse(value: unknown):
    | { success: true; data: T }
    | {
        success: false;
        error: { issues: ReadonlyArray<{ code: string; path: ReadonlyArray<PropertyKey> }> };
      };
};
type Out<S extends { _output: unknown }> = S["_output"];

export type ChatPeopleData = Out<typeof ChatPeople>;
export type ChatChangesData = Out<typeof ChatChanges>;
export type ChatReactorsData = Out<typeof ChatReactors>;
export type ChatRoomsData = Out<typeof ChatRoomsResponse>;
export type ChatConsentAsksData = Out<typeof ChatConsentAsks>;
export type ChatPostResponseData = Out<typeof ChatPostResponse>;

const call = <T>(
  schema: Schema<T>,
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  body?: unknown,
): Promise<T> =>
  request<T>(method, path, {
    ...(body !== undefined ? { body } : null),
    response: schema,
  });

/** What the posts read is anchored on (exactly one; default `unread`). */
export type PostsAnchor =
  | { anchor: "unread" | "latest" }
  | { before: string }
  | { after: string }
  | { around: string };

const postsQuery = (a: PostsAnchor): string =>
  Object.entries(a)
    .map(([k, v]) => `${k}=${enc(v)}`)
    .join("&");

/** Typed chat endpoints (contracts/api.md "Endpoints"). The screens call these through TanStack Query or the room hooks. */
export const chatApi = {
  badge: () => call(ChatBadge, "GET", "/v1/chat/badge"),
  rooms: () => call(ChatRoomsResponse, "GET", "/v1/chat/rooms"),
  consentAsks: (installationId: string) =>
    call(ChatConsentAsks, "GET", `/v1/chat/consent-asks?installationId=${enc(installationId)}`),
  room: (teamId: string) => call(ChatRoomHeader, "GET", `/v1/chat/rooms/${enc(teamId)}`),
  posts: (teamId: string, a: PostsAnchor) =>
    call(ChatPostsPage, "GET", `/v1/chat/rooms/${enc(teamId)}/posts?${postsQuery(a)}`),
  changes: (teamId: string, since: string, viewer: string) =>
    call(
      ChatChanges,
      "GET",
      `/v1/chat/rooms/${enc(teamId)}/changes?since=${enc(since)}&viewer=${enc(viewer)}`,
    ),
  people: (teamId: string) => call(ChatPeople, "GET", `/v1/chat/rooms/${enc(teamId)}/people`),
  send: (
    teamId: string,
    body: {
      postId: string;
      text: string;
      quotePostId: string | null;
      mentionAdultIds: string[];
      eventId?: string | null;
    },
  ) => call(ChatPostResponse, "POST", `/v1/chat/rooms/${enc(teamId)}/posts`, body),
  eventPosts: (teamId: string, eventId: string, limit = 3) =>
    call(
      ChatEventPosts,
      "GET",
      `/v1/chat/rooms/${enc(teamId)}/events/${enc(eventId)}/posts?limit=${limit}`,
    ),
  markRead: (teamId: string, through: string) =>
    request("POST", `/v1/chat/rooms/${enc(teamId)}/read`, { body: { through } }),
  mute: (teamId: string, muted: boolean) =>
    request("PUT", `/v1/chat/rooms/${enc(teamId)}/mute`, { body: { muted } }),
  edit: (
    postId: string,
    body: { expectedVersion: number; text: string; mentionAdultIds: string[] },
  ) => call(ChatPostResponse, "PATCH", `/v1/chat/posts/${enc(postId)}`, body),
  remove: (postId: string, reportId?: string) =>
    call(
      ChatPostResponse,
      "POST",
      `/v1/chat/posts/${enc(postId)}/remove`,
      reportId ? { reportId } : {},
    ),
  react: (postId: string, emoji: ChatEmoji, on: boolean) =>
    call(
      ChatPostResponse,
      on ? "PUT" : "DELETE",
      `/v1/chat/posts/${enc(postId)}/reactions/${enc(emoji)}`,
    ),
  reactors: (postId: string) =>
    call(ChatReactors, "GET", `/v1/chat/posts/${enc(postId)}/reactions`),
  report: (postId: string, body: { reportId: string; note: string | null }) =>
    call(ReportChatPostResponse, "POST", `/v1/chat/posts/${enc(postId)}/report`, body),
  postRoom: (postId: string) => call(ChatPostRoom, "GET", `/v1/chat/posts/${enc(postId)}/room`),
  reportDetail: (orgId: string, reportId: string) =>
    call(ChatReportDetail, "GET", `/v1/admin/orgs/${enc(orgId)}/chat-reports/${enc(reportId)}`),
  closeReport: (orgId: string, reportId: string, expectedVersion: number) =>
    call(
      ChatReportVersion,
      "POST",
      `/v1/admin/orgs/${enc(orgId)}/chat-reports/${enc(reportId)}/close`,
      { expectedVersion },
    ),
};
