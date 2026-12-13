/**
 * 023 T004 [FR-011] The gap under a chat post (plan D7): PostRow's action row (Reply, React, time) is pulled up by the tap target's slack
 * the tap target's slack at the current text size, capped at the space above the row, only when the post has no reactions. The row has no test id of its own: it is the wrapper(s)
 * between the Reply button (`chat-reply-<id>`) and the post's body, so the test sums `marginTop` over the ancestors of the Reply button
 * that do not contain the post (`chat-post-<id>`).
 */
import { describe, expect, it } from "@jest/globals";
import { themeFor } from "@sm/theme";
import Room from "@/app/(tabs)/chat/[teamId]";
import { pullUpFor } from "@/features/chat/PostRow";
import { newApi } from "../_support";
import { CH, chatPost, navyChat, PID } from "../fake-api/chat";
import { aliceMe } from "../fixtures";
import { renderApp } from "../render";

type Node = { props: Record<string, unknown>; parent: Node | null; children?: unknown[] };
const contains = (n: Node, id: string): boolean => {
  const walk = (x: unknown): boolean => {
    if (!x || typeof x !== "object") return false;
    const h = x as Node;
    return h.props?.testID === id || (h.children ?? []).some(walk);
  };
  return walk(n);
};
const flat = (style: unknown): { marginTop?: number } => {
  const out: Record<string, unknown> = {};
  const add = (s: unknown): void => {
    if (Array.isArray(s)) s.forEach(add);
    else if (s && typeof s === "object") Object.assign(out, s);
  };
  add(style);
  return out as { marginTop?: number };
};

async function actionRowMarginTop(reactions: Parameters<typeof chatPost>[0]["reactions"]) {
  const api = navyChat(newApi({ me: aliceMe }), [
    chatPost({ n: 1, text: "Practice at 5", reactions }),
  ]);
  const r = await renderApp(<Room />, { api, params: { teamId: CH.navy } });
  const reply = r.byTestId(`chat-reply-${PID(1)}`) as unknown as Node;
  let sum = 0;
  let n: Node | null = reply.parent;
  while (n && !contains(n, `chat-post-${PID(1)}`)) {
    sum += flat(n.props.style).marginTop ?? 0;
    n = n.parent;
  }
  expect(n).not.toBeNull(); // reached the post's body from the Reply button
  return sum;
}

describe("[FR-011] the action row under a post", () => {
  it("no reactions: pulled up by the tap target's slack, capped at the space above the row (review fix: never over the text)", async () => {
    const t = themeFor("light");
    expect(await actionRowMarginTop([])).toBe(-pullUpFor(t, 1));
    expect(pullUpFor(t, 1)).toBe(t.space.xs * 2);
  });

  it("with reactions: no offset", async () => {
    expect(await actionRowMarginTop([{ emoji: "thumbs_up", count: 2, mine: false }])).toBe(0);
  });
});

describe("[FR-011] pullUpFor: the pull follows the text size", () => {
  const t = themeFor("light");
  it("at 1x: the slack (12) capped at the text-to-row space (8)", () => {
    expect(pullUpFor(t, 1)).toBe(
      Math.min((t.size.minTapTarget - t.type.label.lineHeight) / 2, t.space.xs * 2),
    );
  });
  it("at 1.5x: the smaller slack", () => {
    expect(pullUpFor(t, 1.5)).toBe((t.size.minTapTarget - t.type.label.lineHeight * 1.5) / 2);
  });
  it("at large sizes the word fills the target: no pull", () => {
    expect(pullUpFor(t, 2.2)).toBe(0);
    expect(pullUpFor(t, 3.5)).toBe(0);
  });
});
