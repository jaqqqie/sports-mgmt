/**
 * 036 A4: a change to a post older than the loaded window (an event change now moves old posts) is not added to the list out of place,
 * and is not reported as a new message. Through `useRoomPosts`, the room's source of posts.
 */
import { describe, expect, it, jest } from "@jest/globals";
import type { ChatPost } from "@sm/contracts";
import { act } from "@testing-library/react-native";
import { chatApi } from "@/features/chat/chatApi";
import { type RoomPosts, useRoomPosts } from "@/features/chat/useRoomPosts";
import { newApi } from "../_support";
import { CH, chatPost, navyChat, PID } from "../fake-api/chat";
import { aliceMe } from "../fixtures";
import { renderApp } from "../render";

type Held = { now?: RoomPosts };
function Probe({ room, onNewPosts }: { room: Held; onNewPosts: (posts: ChatPost[]) => void }) {
  room.now = useRoomPosts({
    teamId: CH.navy,
    ready: true,
    at: undefined,
    firstUnread: null,
    viewerId: "00000000-0000-4000-8000-000000000036",
    onNotFound: () => {},
    onNewPosts,
  });
  return null;
}

async function openWindow() {
  const api = navyChat(
    newApi({ me: aliceMe }),
    [1, 2, 3, 4, 5, 6].map((n) => chatPost({ n })),
    { init: { pageSize: 3 } },
  );
  const onNewPosts = jest.fn<(posts: ChatPost[]) => void>();
  const room: Held = {};
  const r = await renderApp(<Probe room={room} onNewPosts={onNewPosts} />, { api });
  await r.settle();
  const posts = () => (room.now as RoomPosts).posts;
  const changes = async () => {
    await act(async () => {
      await (room.now as RoomPosts).refreshChanges();
    });
  };
  expect(posts().map((p) => p.id)).toEqual([PID(4), PID(5), PID(6)]);
  expect((room.now as RoomPosts).olderCursor).not.toBeNull();
  return { api, room, posts, changes, onNewPosts };
}

describe("[036 A4] changes while earlier messages are not loaded", () => {
  it("an older post is left where it is: not added, not reported as new", async () => {
    const { api, posts, changes, onNewPosts } = await openWindow();
    api.chat.change(CH.navy, PID(1), { text: "Old, touched" });
    await changes();
    expect(posts().map((p) => p.id)).toEqual([PID(4), PID(5), PID(6)]);
    expect(onNewPosts).not.toHaveBeenCalled();
  });

  it("in the same answer a new post is still added and reported, and a loaded one replaced", async () => {
    const { api, posts, changes, onNewPosts } = await openWindow();
    api.chat.change(CH.navy, PID(2), { text: "Old, touched" });
    api.chat.change(CH.navy, PID(4), { text: "Loaded, touched" });
    api.chat.append(CH.navy, chatPost({ n: 7 }));
    await changes();
    expect(posts().map((p) => p.id)).toEqual([PID(4), PID(5), PID(6), PID(7)]);
    expect(posts()[0]?.text).toBe("Loaded, touched");
    expect(onNewPosts.mock.calls.flatMap(([added]) => added.map((p) => p.id))).toEqual([PID(7)]);
  });

  it("a change that comes while the older page is being read is on that page when it shows", async () => {
    const { api, posts, changes, room } = await openWindow();
    // The page is read at once, and its answer arrives only after the change has.
    const read = chatApi.posts;
    let release = () => {};
    const until = new Promise<void>((done) => {
      release = done;
    });
    const spy = jest.spyOn(chatApi, "posts").mockImplementation(async (...args) => {
      const page = await read(...args);
      await until;
      return page;
    });
    let loading: Promise<void> | undefined;
    await act(async () => {
      loading = (room.now as RoomPosts).loadOlder();
      await new Promise((r) => setTimeout(r, 50));
    });
    api.chat.change(CH.navy, PID(2), { text: "Old, touched" });
    await changes();
    await act(async () => {
      release();
      await loading;
    });
    spy.mockRestore();
    expect(posts().map((p) => p.id)).toEqual([1, 2, 3, 4, 5, 6].map(PID));
    expect(posts().find((p) => p.id === PID(2))?.text).toBe("Old, touched");
  });
});
