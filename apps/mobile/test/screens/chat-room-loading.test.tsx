/**
 * 034: a room opens without a blank wait. The header and the first page are asked for together; the name (from the list) and a placeholder
 * stand in until both are in, and what the header decides (divider, where the room opens, the read mark, lost access) is the same whichever
 * answer comes first. Reads are held with `chat.holdReads`, so each order really happens.
 */
import { describe, expect, it } from "@jest/globals";
import { useQueryClient } from "@tanstack/react-query";
import { userEvent } from "@testing-library/react-native";
import { type ReactElement, useState } from "react";
import { queryKeys } from "@/api/keys";
import Room from "@/app/(tabs)/chat/[teamId]";
import { newApi, textOf } from "../_support";
import {
  CH,
  type ChatApi,
  chatPost,
  cursorS,
  navyChat,
  PEOPLE,
  PID,
  roomHeader,
  roomRow,
} from "../fake-api/chat";
import { aliceMe } from "../fixtures";
import { renderApp } from "../render";

const HEADER = new RegExp(`/rooms/${CH.navy}$`);
const POSTS = /\/posts$/;
const five = () => [1, 2, 3, 4, 5].map((n) => chatPost({ n, text: `Post ${n}` }));
const world = (header = {}, posts = five()) => navyChat(newApi({ me: aliceMe }), posts, { header });

/** Puts what an earlier screen left in the cache there before the room mounts. */
function Seeded({
  list,
  header,
  children,
}: {
  list?: object;
  header?: object;
  children: ReactElement;
}) {
  const qc = useQueryClient();
  useState(() => {
    if (list) qc.setQueryData(queryKeys.chatRooms, list);
    if (header) qc.setQueryData(queryKeys.chatRoom(CH.navy), header);
  });
  return children;
}
const open = (api: ChatApi, seed: { list?: object; header?: object } = {}, params = {}) =>
  renderApp(
    <Seeded {...seed}>
      <Room />
    </Seeded>,
    { api, params: { teamId: CH.navy, ...params } },
  );
type R = Awaited<ReturnType<typeof open>>;
const postReads = (api: ChatApi) => api.chat.reads.filter((p) => /\/posts\?/.test(p));

describe("[034 A1] while the room loads", () => {
  it("shows the listed name and a placeholder, then the room", async () => {
    const api = world();
    const releases = [api.chat.holdReads(HEADER), api.chat.holdReads(POSTS)];
    const r = await open(api, { list: { active: [roomRow()], archived: [] } });
    expect(textOf(r.byTestId("chat-room-loading-title"))).toBe(roomRow().teamName);
    expect(r.queryByTestId("placeholder")).not.toBeNull();
    for (const release of releases) release();
    await r.settle();
    expect(r.queryByTestId("chat-room-loading-title")).toBeNull();
    expect(r.queryByTestId("placeholder")).toBeNull();
    expect(r.queryByTestId(`chat-post-${PID(5)}`)).not.toBeNull();
  });

  it("with no list in the app yet: the placeholder alone", async () => {
    const api = world();
    api.chat.holdReads(HEADER);
    const r = await open(api);
    expect(r.queryByTestId("chat-room-loading-title")).toBeNull();
    expect(r.queryByTestId("placeholder")).not.toBeNull();
  });

  it("a failed read shows its error, not a placeholder that never ends", async () => {
    for (const path of [HEADER, POSTS]) {
      const api = world();
      api.chat.fail("GET", path, { status: 400, code: "bad_request" }, 5);
      const r = await open(api);
      expect(r.queryByTestId("placeholder")).toBeNull();
      expect(r.queryByTestId(`chat-post-${PID(5)}`)).toBeNull();
      await r.view.unmount();
    }
  });
});

describe("[034] a failure while opening", () => {
  it("one passing failure of each read recovers by itself", async () => {
    const api = world();
    for (const path of [HEADER, POSTS])
      api.chat.fail("GET", path, { status: 500, code: "internal" });
    const r = await open(api);
    expect(r.queryByTestId(`chat-post-${PID(5)}`)).not.toBeNull();
  });

  it("both reads failed: one error, whose one button reads both again", async () => {
    const api = world();
    for (const path of [HEADER, POSTS])
      api.chat.fail("GET", path, { status: 500, code: "internal" }, 2);
    const r = await open(api);
    const again = r.view.getAllByRole("button", { name: /try again/i });
    expect(again).toHaveLength(1);
    await userEvent.press(again[0] as (typeof again)[number]);
    await r.settle();
    expect(r.queryByTestId(`chat-post-${PID(5)}`)).not.toBeNull();
  });
});

describe("[034 A2] the header and the posts are asked for together", () => {
  it("the posts are read while the header is still on its way", async () => {
    const api = world();
    api.chat.holdReads(HEADER);
    await open(api);
    expect(postReads(api)).toHaveLength(1);
  });
});

describe("[034 A3] the same room whichever answer comes first", () => {
  const opensAtThird = (r: R, api: ChatApi) => {
    expect(textOf(r.byTestId("chat-new-divider"))).toBe("3 new");
    expect(r.focus.testID()).toBe(`chat-post-${PID(3)}`);
    expect(api.chat.readMarks).toEqual([{ teamId: CH.navy, through: cursorS(5) }]);
  };

  it.each([
    ["header", POSTS],
    ["posts", HEADER],
  ])("%s first: divider, opening post and read mark", async (_first, later) => {
    const api = world({ firstUnread: cursorS(3) });
    const release = api.chat.holdReads(later);
    const r = await open(api);
    expect(r.queryByTestId(`chat-post-${PID(3)}`)).toBeNull();
    expect(api.chat.readMarks).toEqual([]);
    release();
    await r.settle();
    opensAtThird(r, api);
  });

  it("reopened with an old header in the cache: the divider comes from this open's header", async () => {
    const api = world({ firstUnread: cursorS(3) });
    const release = api.chat.holdReads(HEADER);
    const r = await open(api, { header: roomHeader({ firstUnread: null }) });
    expect(textOf(r.byTestId("chat-room-title"))).toBe("3rd–4th Navy");
    expect(r.queryByTestId(`chat-post-${PID(3)}`)).toBeNull();
    release();
    await r.settle();
    opensAtThird(r, api);
  });

  it("a post that came in between the two reads is there, under the divider, and is read through", async () => {
    const api = world();
    const release = api.chat.holdReads(HEADER);
    const r = await open(api);
    api.chat.append(CH.navy, chatPost({ n: 6, text: "Just now", sender: PEOPLE.kendra }));
    const room = api.chat.rooms[CH.navy];
    if (room) room.header = { ...room.header, firstUnread: cursorS(6) };
    release();
    await r.settle();
    expect(textOf(r.byTestId("chat-new-divider"))).toBe("1 new");
    expect(r.queryByTestId(`chat-post-${PID(6)}`)).not.toBeNull();
    expect(api.chat.readMarks).toEqual([{ teamId: CH.navy, through: cursorS(6) }]);
  });

  it("a post that came in after a page that already has the first unread one is not missed", async () => {
    const api = world({ firstUnread: cursorS(3) });
    const release = api.chat.holdReads(HEADER);
    const r = await open(api);
    api.chat.append(CH.navy, chatPost({ n: 6, text: "Just now", sender: PEOPLE.kendra }));
    release();
    await r.settle();
    expect(r.queryByTestId(`chat-post-${PID(6)}`)).not.toBeNull();
    expect(api.chat.readMarks.at(-1)).toEqual({ teamId: CH.navy, through: cursorS(6) });
  });

  it("the catch-up read fails: the messages already read still show", async () => {
    const api = world();
    const release = api.chat.holdReads(HEADER);
    const r = await open(api);
    api.chat.fail("GET", /\/changes$/, { status: 500, code: "internal" }, 5);
    const room = api.chat.rooms[CH.navy];
    if (room) room.header = { ...room.header, firstUnread: cursorS(6) };
    release();
    await r.settle();
    expect(r.queryByTestId(`chat-post-${PID(5)}`)).not.toBeNull();
  });

  it("no message box until the messages are in, even with the header cached", async () => {
    const api = world();
    const release = api.chat.holdReads(POSTS);
    const r = await open(api, { header: roomHeader() });
    expect(r.queryByTestId("chat-composer")).toBeNull();
    release();
    await r.settle();
    expect(r.queryByTestId("chat-composer")).not.toBeNull();
  });

  it.each([
    ["header", POSTS],
    ["posts", HEADER],
  ])("lost access said by the %s alone leaves the room once", async (first, held) => {
    const api = world();
    api.chat.holdReads(held);
    api.chat.fail(
      "GET",
      first === "header" ? HEADER : POSTS,
      { status: 404, code: "not_found" },
      5,
    );
    const r = await open(api);
    expect(r.announcements.filter((a) => /no longer in this team/.test(a))).toHaveLength(1);
    expect(r.router.calls.filter((c) => c.method === "dismissTo")).toHaveLength(1);
  });
});
