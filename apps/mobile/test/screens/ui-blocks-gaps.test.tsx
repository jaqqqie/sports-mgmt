/**
 * 014 audit additions: [US1-AS5] Activity's unread mark is the word "New"; [US1-AS7] a muted chat room shows a
 * bell-off icon plus the word "Muted"; spec edge "error after data keeps data and shows the box above it".
 */
import { describe, expect, it } from "@jest/globals";
import { act } from "@testing-library/react-native";
import ChatIndex from "@/app/(tabs)/chat/index";
import ActivityTab from "@/app/(tabs)/home/activity/index";
import Kids from "@/app/(tabs)/kids/index";
import { newApi } from "../_support";
import type { FakeApiImpl } from "../fake-api";
import { CH, chatOn, roomRow } from "../fake-api/chat";
import { aliceMe, c1AsAlice, ID as FID, notice } from "../fixtures";
import { renderApp } from "../render";

describe("[US1-AS5] Activity unread mark", () => {
  it("an unread notice shows the visible word 'New'; a read one does not", async () => {
    const read = notice({ id: FID.notice4, readAt: "2026-11-29T09:00:00.000Z" });
    const r = await renderApp(<ActivityTab />, {
      api: newApi({ me: aliceMe, notices: [notice({ id: FID.notice1 }), read] }),
    });
    const unread = r.byTestId(`notice-row-${FID.notice1}`);
    expect(JSON.stringify(unread.children)).toContain("New");
    expect(JSON.stringify(r.byTestId(`notice-row-${FID.notice4}`).children)).not.toContain("New");
  });
});

describe("[US1-AS7] muted chat room", () => {
  it("shows the word 'Muted' and a bell-off icon, not an emoji", async () => {
    const api = chatOn(newApi({ me: aliceMe }), {
      badge: { showTab: true, unread: 0, mention: false },
      list: { active: [roomRow({ muted: true, unread: 5 })], archived: [] },
    });
    const r = await renderApp(<ChatIndex />, { api });
    const mark = r.byTestId(`chat-row-muted-${CH.navy}`);
    expect(JSON.stringify(mark.children)).toContain("Muted");
    expect(JSON.stringify(r.view.toJSON())).not.toContain("🔕");
    // The icon (an SVG) sits beside the marked word, inside the same tinted label.
    const label = mark.parent;
    expect(label).not.toBeNull();
    expect(/RNSVG|Svg/i.test(JSON.stringify(label?.toJSON?.() ?? label?.children))).toBe(true);
  });
});

describe("[FR-006] error after data", () => {
  it("a refetch that fails keeps the rows and shows the error box with Try again", async () => {
    const api = newApi({ me: aliceMe, children: [c1AsAlice()] });
    const r = await renderApp(<Kids />, { api });
    expect(r.queryByTestId(`kid-row-${FID.c1}`)).not.toBeNull();
    const impl = api as unknown as FakeApiImpl;
    const inner = impl.handle.bind(impl);
    impl.handle = async (input, init) => {
      if (
        new URL(String(input), "http://fake.test").pathname === "/v1/children" &&
        (init?.method ?? "GET") === "GET"
      )
        throw new TypeError("Network request failed");
      return inner(input, init);
    };
    await act(async () => {
      await r.queryClient.invalidateQueries();
    });
    await r.settle();
    expect(r.queryByTestId(`kid-row-${FID.c1}`)).not.toBeNull();
    expect(r.view.queryAllByTestId("banner-retry").length).toBeGreaterThan(0);
  });
});
