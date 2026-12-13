/**
 * 023 (user 2026-12-12; release blocker 28): above 1.5x text the chat room draws in the platform font, because Inter sets about
 * 12% wider than the iPhone's font and, at the largest size, a post no longer fits on an iPhone SE. The 2x cap stays (WCAG 1.4.4).
 */
import { describe, expect, it } from "@jest/globals";
import { themeFor, withSystemFont } from "@sm/theme";
import Room from "@/app/(tabs)/chat/[teamId]";
import { CHAT_SYSTEM_FONT_ABOVE } from "@/features/chat/RoomScreen";
import { newApi } from "../_support";
import { CH, chatPost, navyChat, PID } from "../fake-api/chat";
import { aliceMe } from "../fixtures";
import { renderApp } from "../render";

const flat = (style: unknown): Record<string, unknown> => {
  const out: Record<string, unknown> = {};
  const add = (s: unknown): void => {
    if (Array.isArray(s)) s.forEach(add);
    else if (s && typeof s === "object") Object.assign(out, s);
  };
  add(style);
  return out;
};

async function postFont(fontScale: number) {
  const api = navyChat(newApi({ me: aliceMe }), [chatPost({ n: 1, text: "Turf shoes are fine" })]);
  const r = await renderApp(<Room />, { api, params: { teamId: CH.navy }, fontScale });
  const s = flat(r.byTestId(`chat-text-${PID(1)}`).props.style);
  return {
    fontFamily: s.fontFamily,
    fontWeight: s.fontWeight,
    max: r.byTestId(`chat-text-${PID(1)}`).props.maxFontSizeMultiplier,
  };
}

describe("[023] chat room font by text size", () => {
  const t = themeFor("light");

  it("at normal sizes the room uses the look's Inter", async () => {
    expect(await postFont(1)).toEqual({
      fontFamily: t.font.family.regular,
      fontWeight: undefined,
      max: 2,
    });
    expect(await postFont(CHAT_SYSTEM_FONT_ABOVE)).toMatchObject({
      fontFamily: t.font.family.regular,
    });
  });

  it("above 1.5x it uses the platform font with the look's weight; the 2x cap is unchanged", async () => {
    expect(await postFont(2)).toEqual({
      fontFamily: "System",
      fontWeight: t.type.body.fontWeight,
      max: 2,
    });
    expect(await postFont(3)).toMatchObject({ fontFamily: "System" });
  });
});

describe("[023] withSystemFont", () => {
  it("swaps only the font; sizes and colours stay the look's; one object per theme", () => {
    const t = themeFor("dark");
    const s = withSystemFont(t);
    expect(s.font.named).toBe(false);
    expect(Object.values(s.font.family).every((f) => f === "System")).toBe(true);
    expect(s.type).toBe(t.type);
    expect(s.color).toBe(t.color);
    expect(withSystemFont(t)).toBe(s);
  });

  it("leaves a system-font look as it is", () => {
    const calm = themeFor("light", "calm");
    expect(withSystemFont(calm)).toBe(calm);
  });
});
