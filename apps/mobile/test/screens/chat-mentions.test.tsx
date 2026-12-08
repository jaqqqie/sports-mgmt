/**
 * T028 [US3] @mentions (`MentionPicker` and the Composer in `@/app/(tabs)/chat/[teamId]`).
 * US3-1 and FR-013 ("@" typed opens a list of the room's people, filtered as typed: coaches first, then admins who have posted, then
 * guardians, each with their tag; choosing one inserts "@Luis Ortega" as a mention; an adult can't mention someone outside the room),
 * contracts "SendChatPostRequest" (`mentionAdultIds`: each must appear as "@" + their name in the text; at most 20; sent as references,
 * not only text), `GET /v1/chat/rooms/{teamId}/people`, US3-2 (a sent mention shows highlighted; the mention of someone who left the
 * room is plain text: in chat-room.test.tsx), FR-031.
 * The tests type at the end of the text (the caret is at the end); the list opens on the "@word" being typed there.
 * Ids (T021): chat-composer, chat-picker, chat-picker-option-<adultId>, chat-send, chat-post-<id>, chat-mention-<postId>-<adultId>.
 */
import { describe, expect, it } from "@jest/globals";
import { fireEvent, userEvent } from "@testing-library/react-native";
import Room from "@/app/(tabs)/chat/[teamId]";
import { itIsAccessibleLargest, newApi, press, textOf } from "../_support";
import {
  CH,
  type ChatApi,
  chatPost,
  idsInOrder,
  navyChat,
  navyPeople,
  PEOPLE,
} from "../fake-api/chat";
import { aliceMe } from "../fixtures";
import { renderApp } from "../render";

const A = (p: { adultId: string }) => `chat-picker-option-${p.adultId}`;
const world = (admins = [PEOPLE.dana]): ChatApi => {
  const api = navyChat(newApi({ me: aliceMe }), [chatPost({ n: 1 })]);
  const room = api.chat.rooms[CH.navy];
  if (room) room.people = { ...navyPeople(), admins };
  return api;
};
const open = (api = world(), extra = {}) =>
  renderApp(<Room />, { api, params: { teamId: CH.navy }, ...extra });
type R = Awaited<ReturnType<typeof open>>;
const type = (r: R, text: string) => fireEvent.changeText(r.byTestId("chat-composer"), text);
const field = (r: R) => String(r.byTestId("chat-composer").props.value ?? "");
const options = (r: R) =>
  idsInOrder(r, /^chat-picker-option-/).filter((id) => id !== A(PEOPLE.tanya)); // I am not offered to myself
const sentBody = (api: ChatApi) =>
  api.chat.requests.find((q) => q.path === `POST /v1/chat/rooms/${CH.navy}/posts`)?.body as {
    text: string;
    mentionAdultIds: string[];
  };

describe("[US3-1] the picker", () => {
  it("is closed until '@' is typed, then lists coaches first, then admins who posted, then guardians", async () => {
    const r = await open();
    expect(r.queryByTestId("chat-picker")).toBeNull();
    await type(r, "@");
    expect(r.queryByTestId("chat-picker")).not.toBeNull();
    expect(options(r)).toEqual(
      [PEOPLE.luis, PEOPLE.kendra, PEOPLE.dana, PEOPLE.rob, PEOPLE.carlos, PEOPLE.jen].map(A),
    );
  });

  it("reads the room's people once (RLS route), and each option shows '<Name>, <tag>' ('Parent' for a family member)", async () => {
    const api = world();
    const r = await open(api);
    await type(r, "@");
    expect(api.callsTo("GET", `/v1/chat/rooms/${CH.navy}/people`).length).toBeGreaterThan(0);
    expect(textOf(r.byTestId(A(PEOPLE.luis)))).toBe("Luis Ortega, Head coach");
    expect(textOf(r.byTestId(A(PEOPLE.kendra)))).toBe("Kendra Price, Coach");
    expect(textOf(r.byTestId(A(PEOPLE.dana)))).toBe("Dana Whitfield, Admin");
    expect(textOf(r.byTestId(A(PEOPLE.rob)))).toBe("Rob Brooks, Parent");
  });

  it("no Admins in the list when none has posted in the room", async () => {
    const r = await open(world([]));
    await type(r, "@");
    expect(r.queryByTestId(A(PEOPLE.dana))).toBeNull();
  });

  it("filters as the adult types, ignoring case: '@ke' -> Kendra; '@brooks' -> Rob", async () => {
    const r = await open();
    await type(r, "@ke");
    expect(options(r)).toEqual([A(PEOPLE.kendra)]);
    await type(r, "@brooks");
    expect(options(r)).toEqual([A(PEOPLE.rob)]);
  });

  it("someone outside the room can't be mentioned: no match shows no options, and a typed '@Zed' sends no mention", async () => {
    const api = world();
    const r = await open(api);
    await type(r, "@Zed");
    expect(options(r)).toEqual([]);
    await type(r, "Hi @Zed");
    await press(r, "chat-send");
    expect(sentBody(api)).toEqual({
      postId: expect.any(String),
      text: "Hi @Zed",
      quotePostId: null,
      mentionAdultIds: [],
    });
  });

  it("an '@' inside a word (an email address) doesn't open the list", async () => {
    const r = await open();
    await type(r, "write to coach@example.test");
    expect(r.queryByTestId("chat-picker")).toBeNull();
  });
});

describe("[US3-1] choosing", () => {
  it("inserts '@Luis Ortega' in place of the typed '@lu', closes the list, and keeps what came before", async () => {
    const r = await open();
    await type(r, "Hi @lu");
    await userEvent.press(r.byTestId(A(PEOPLE.luis)));
    await r.settle();
    expect(field(r)).toMatch(/^Hi @Luis Ortega\s?$/);
    expect(r.queryByTestId("chat-picker")).toBeNull();
  });

  it("Send carries the mention as a reference: mentionAdultIds holds the adult, the text holds '@Luis Ortega'", async () => {
    const api = world();
    const r = await open(api);
    await type(r, "@lu");
    await userEvent.press(r.byTestId(A(PEOPLE.luis)));
    await r.settle();
    await fireEvent.changeText(
      r.byTestId("chat-composer"),
      `${field(r).trimEnd()} can you confirm the picture-day slot?`,
    );
    await press(r, "chat-send");
    expect(sentBody(api).mentionAdultIds).toEqual([PEOPLE.luis.adultId]);
    expect(sentBody(api).text).toBe("@Luis Ortega can you confirm the picture-day slot?");
  });

  it("two mentions are two references; the same person twice is one", async () => {
    const api = world();
    const r = await open(api);
    for (const p of [PEOPLE.luis, PEOPLE.kendra, PEOPLE.luis]) {
      await type(r, `${field(r)}@${p.name.slice(0, 2)}`);
      await userEvent.press(r.byTestId(A(p)));
      await r.settle();
    }
    await press(r, "chat-send");
    expect([...sentBody(api).mentionAdultIds].sort()).toEqual(
      [PEOPLE.luis.adultId, PEOPLE.kendra.adultId].sort(),
    );
  });

  it("deleting the '@Name' from the text drops the reference (each id must appear as '@' + name in the text)", async () => {
    const api = world();
    const r = await open(api);
    await type(r, "@lu");
    await userEvent.press(r.byTestId(A(PEOPLE.luis)));
    await r.settle();
    await type(r, "never mind");
    await press(r, "chat-send");
    expect(sentBody(api).mentionAdultIds).toEqual([]);
  });

  it("the sent post shows the mention highlighted", async () => {
    const api = world();
    const r = await open(api);
    await type(r, "@ke");
    await userEvent.press(r.byTestId(A(PEOPLE.kendra)));
    await r.settle();
    await press(r, "chat-send");
    const id = (sentBody(api) as unknown as { postId: string }).postId;
    expect(r.queryByTestId(`chat-mention-${id}-${PEOPLE.kendra.adultId}`)).not.toBeNull();
  });

  it("[FR-031] each option is a labelled button", async () => {
    const r = await open();
    await type(r, "@");
    expect(r.byTestId(A(PEOPLE.luis)).props.accessibilityRole).toBe("button");
  });
});

itIsAccessibleLargest(
  "[FR-031] [SC-006]",
  "the @ picker",
  async ({ scheme, viewport, fontScale }) => {
    const r = await open(world(), { scheme, viewport, ...(fontScale ? { fontScale } : null) });
    await type(r, "@");
    return r;
  },
);
