/**
 * T028 [US3] The typing indicator (`useChatLive`, `TypingLine` in `@/app/(tabs)/chat/[teamId]`).
 * US3-3 and FR-014 (a member typing in the composer: the room's other open viewers see "Luis Ortega is typing…", two: "Luis Ortega and
 * Kendra Price are typing…", more: "3 people are typing…" above the composer; it goes when they send, after about 5 seconds without a
 * keystroke; typing is never stored and never pushed), contracts "Live socket" (the app sends `{ t: "typing" }` at most once per
 * `CHAT_TYPING_SEND_EVERY_MS` = 2,000 ms while the composer changes; the server sends `{ t: "typing", teamId, adultId }`; the app maps
 * adultId to a name through `/people`; unknown ids are ignored; `CHAT_TYPING_SHOW_MS` = 5,000), FR-031 (the line is announced politely,
 * not on every change: at most once per change of the sentence).
 * The clock: both Date (`device.clock.advance`) and timers (`jest.advanceTimersByTime`) are moved, so either way of counting works.
 * Ids (T021): chat-composer, chat-typing, chat-post-<id>.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { act, fireEvent } from "@testing-library/react-native";
import Room from "@/app/(tabs)/chat/[teamId]";
import { clearDrafts } from "@/features/chat/drafts";
import { itIsAccessibleLargest, newApi, textOf } from "../_support";
import { CH, type ChatApi, chatPost, navyChat, PEOPLE } from "../fake-api/chat";
import { installFakeSocket } from "../fake-socket";
import { aliceMe } from "../fixtures";
import { renderApp } from "../render";

beforeEach(clearDrafts); // a draft left by one test would make the next start with text
afterEach(() => {
  jest.useRealTimers();
});
const fakeTimers = () =>
  jest.useFakeTimers({
    advanceTimers: true,
    doNotFake: [
      "Date",
      "nextTick",
      "queueMicrotask",
      "performance",
      "hrtime",
      "setImmediate",
      "clearImmediate",
    ],
  });
const world = (): ChatApi => navyChat(newApi({ me: aliceMe }), [chatPost({ n: 1 })]);
type R = Awaited<ReturnType<typeof renderApp>>;
async function room() {
  fakeTimers();
  const socket = installFakeSocket();
  const api = world();
  const r = await renderApp(<Room />, { api, params: { teamId: CH.navy } });
  await socket.connect(CH.navy);
  return { r, api, socket, ws: socket.latest() };
}
const advance = async (r: R, ms: number) => {
  r.device.clock.advance(ms);
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
  await r.settle();
};
const typed = (ws: { sent(): Array<Record<string, unknown>> }) =>
  ws.sent().filter((m) => m.t === "typing");
const incoming = async (ws: { receive(m: object): Promise<void> }, p: { adultId: string }) =>
  ws.receive({ t: "typing", teamId: CH.navy, adultId: p.adultId });
const line = (r: R) => r.queryByTestId("chat-typing");

describe("[FR-014] what the app sends while I type", () => {
  it("one { t: 'typing' } for a burst of keystrokes, and another once 2 seconds have passed", async () => {
    const { r, ws } = await room();
    const type = (text: string) => fireEvent.changeText(r.byTestId("chat-composer"), text);
    await type("H");
    await type("He");
    await type("Hel");
    expect(typed(ws)).toEqual([{ t: "typing" }]);
    await advance(r, 2_100);
    await type("Hell");
    expect(typed(ws)).toHaveLength(2);
  });

  it("nothing is sent when the composer is emptied, or by a keystroke in a room the socket isn't watching", async () => {
    const { r, ws } = await room();
    await fireEvent.changeText(r.byTestId("chat-composer"), "");
    expect(typed(ws)).toEqual([]);
    ws.sentRaw.length = 0;
    await ws.serverClose(1001);
    await fireEvent.changeText(r.byTestId("chat-composer"), "x");
    expect(typed(ws)).toEqual([]);
  });

  it("typing is never a REST call (never stored)", async () => {
    const { r, api } = await room();
    await fireEvent.changeText(r.byTestId("chat-composer"), "abc");
    expect(api.chat.requests).toEqual([]);
  });
});

describe("[US3-3] the line goes when typing stops (typing_stop)", () => {
  const stops = (ws: { sent(): Array<Record<string, unknown>> }) =>
    ws.sent().filter((m) => m.t === "typing_stop");

  it("emptying the composer sends { t: 'typing_stop' } at once, and the next keystroke sends typing again without the 2 s wait", async () => {
    const { r, ws } = await room();
    const type = (text: string) => fireEvent.changeText(r.byTestId("chat-composer"), text);
    await type("H");
    expect(typed(ws)).toHaveLength(1);
    await type("");
    expect(stops(ws)).toEqual([{ t: "typing_stop" }]);
    await type("W");
    expect(typed(ws)).toHaveLength(2);
  });

  it("an already empty composer sends no typing_stop", async () => {
    const { r, ws } = await room();
    await fireEvent.changeText(r.byTestId("chat-composer"), "");
    expect(stops(ws)).toEqual([]);
  });

  it("leaving the room sends typing_stop before the socket closes", async () => {
    const { r, ws } = await room();
    await fireEvent.changeText(r.byTestId("chat-composer"), "H");
    await r.view.unmount();
    expect(stops(ws)).toEqual([{ t: "typing_stop" }]);
    expect(ws.closedByApp).toBe(1000);
  });

  it("a server { typing: false } for someone typing clears their line at once", async () => {
    const { r, ws } = await room();
    await incoming(ws, PEOPLE.luis);
    await r.settle();
    expect(line(r)).not.toBeNull();
    await ws.receive({ t: "typing", teamId: CH.navy, adultId: PEOPLE.luis.adultId, typing: false });
    await r.settle();
    expect(line(r)).toBeNull();
  });
});

describe("[US3-3] the line above the composer", () => {
  it("one person: 'Luis Ortega is typing…'", async () => {
    const { r, ws } = await room();
    expect(line(r)).toBeNull();
    await incoming(ws, PEOPLE.luis);
    await r.settle();
    expect(textOf(r.byTestId("chat-typing"))).toBe("Luis Ortega is typing…");
  });

  it("two people: 'Luis Ortega and Kendra Price are typing…'; three: '3 people are typing…'", async () => {
    const { r, ws } = await room();
    await incoming(ws, PEOPLE.luis);
    await incoming(ws, PEOPLE.kendra);
    await r.settle();
    expect(textOf(r.byTestId("chat-typing"))).toBe("Luis Ortega and Kendra Price are typing…");
    await incoming(ws, PEOPLE.rob);
    await r.settle();
    expect(textOf(r.byTestId("chat-typing"))).toBe("3 people are typing…");
  });

  it("it goes about 5 seconds after the last keystroke; a fresh keystroke keeps it", async () => {
    const { r, ws } = await room();
    await incoming(ws, PEOPLE.luis);
    await advance(r, 3_000);
    await incoming(ws, PEOPLE.luis); // still typing
    await advance(r, 3_000);
    expect(textOf(r.byTestId("chat-typing"))).toBe("Luis Ortega is typing…");
    await advance(r, 2_500);
    expect(line(r)).toBeNull();
  });

  it("one person stopping leaves the other: two -> one", async () => {
    const { r, ws } = await room();
    await incoming(ws, PEOPLE.luis);
    await advance(r, 3_000);
    await incoming(ws, PEOPLE.kendra);
    await advance(r, 2_500); // Luis expired (5.5 s), Kendra has 2.5 s of 5
    expect(textOf(r.byTestId("chat-typing"))).toBe("Kendra Price is typing…");
  });

  it("it goes when that person's post arrives", async () => {
    const { r, api, ws } = await room();
    await incoming(ws, PEOPLE.luis);
    await r.settle();
    expect(line(r)).not.toBeNull();
    api.chat.append(CH.navy, chatPost({ n: 2, text: "Done typing" }));
    await ws.receive({ t: "changed", teamId: CH.navy });
    await r.settle();
    expect(line(r)).toBeNull();
  });

  it("an adult id the app can't map to a name is ignored (no line, no crash)", async () => {
    const { r, ws } = await room();
    await incoming(ws, { adultId: "c0a00000-0000-4000-8000-0000000000ff" });
    await r.settle();
    expect(line(r)).toBeNull();
  });

  it("a typing message for another room is ignored", async () => {
    const { r, ws } = await room();
    await ws.receive({ t: "typing", teamId: CH.gold, adultId: PEOPLE.luis.adultId });
    await r.settle();
    expect(line(r)).toBeNull();
  });

  it("leaving the room clears it (the line is gone on a new visit until typing arrives)", async () => {
    const { r, ws } = await room();
    await incoming(ws, PEOPLE.luis);
    await r.settle();
    await r.view.unmount();
    const again = await renderApp(<Room />, { api: world(), params: { teamId: CH.navy } });
    expect(again.queryByTestId("chat-typing")).toBeNull();
    void ws;
  });
});

describe("[FR-031] the announcement", () => {
  it("the line is a polite live region", async () => {
    const { r, ws } = await room();
    await incoming(ws, PEOPLE.luis);
    await r.settle();
    const el = r.byTestId("chat-typing");
    expect(el.props.accessibilityLiveRegion ?? el.props["aria-live"]).toBe("polite");
  });

  it("each sentence is announced once, however many typing messages keep it alive; a changed sentence is announced again", async () => {
    const { r, ws } = await room();
    const said = () => r.announcements.filter((a) => /typing…$/.test(a));
    await incoming(ws, PEOPLE.luis);
    await advance(r, 1_000);
    await incoming(ws, PEOPLE.luis);
    await advance(r, 1_000);
    await incoming(ws, PEOPLE.luis);
    await r.settle();
    expect(said()).toEqual(["Luis Ortega is typing…"]);
    await incoming(ws, PEOPLE.kendra);
    await r.settle();
    expect(said()).toEqual(["Luis Ortega is typing…", "Luis Ortega and Kendra Price are typing…"]);
  });
});

itIsAccessibleLargest(
  "[FR-031] [SC-006]",
  "the room with a typing line",
  async ({ scheme, viewport, fontScale }) => {
    const socket = installFakeSocket();
    const r = await renderApp(<Room />, {
      api: world(),
      params: { teamId: CH.navy },
      ...(scheme ? { scheme } : null),
      ...(viewport ? { viewport } : null),
      ...(fontScale ? { fontScale } : null),
    });
    await socket.connect(CH.navy);
    await socket.latest().receive({ t: "typing", teamId: CH.navy, adultId: PEOPLE.luis.adultId });
    await r.settle();
    return r;
  },
);
