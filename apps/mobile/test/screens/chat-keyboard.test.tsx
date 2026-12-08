/**
 * The room and its sheets stay above the keyboard (found by the 012 phone flows: the composer and the Report button sat under it).
 * The room's `KeyboardAvoidingView` is offset by the room's distance from the top of the window, since it measures against its parent; the
 * sheets are keyboard-avoiding too.
 */
import { describe, expect, it, jest } from "@jest/globals";
import { fireEvent, userEvent, waitFor } from "@testing-library/react-native";
import { KeyboardAvoidingView, View } from "react-native";
import Room from "@/app/(tabs)/chat/[teamId]";
import { newApi, press } from "../_support";
import { CH, chatPost, navyChat, PEOPLE, PID } from "../fake-api/chat";
import { aliceMe } from "../fixtures";
import { renderApp } from "../render";

const carlos = chatPost({ n: 1, sender: PEOPLE.carlos, text: "Hello", can: { report: true } });
/** The props every `KeyboardAvoidingView` was rendered with. */
const watchKav = () => {
  const seen: Record<string, unknown>[] = [];
  const original = KeyboardAvoidingView.prototype.render;
  const spy = jest
    .spyOn(KeyboardAvoidingView.prototype, "render")
    .mockImplementation(function (this: { props: Record<string, unknown> }) {
      seen.push(this.props);
      return original.call(this as never);
    });
  return { seen, stop: () => spy.mockRestore() };
};
const open = () =>
  renderApp(<Room />, {
    api: navyChat(newApi({ me: aliceMe }), [carlos]),
    params: { teamId: CH.navy },
  });

describe("keyboard avoidance", () => {
  it("offsets the room by its distance from the top of the window", async () => {
    const spy = jest
      .spyOn(View.prototype, "measureInWindow")
      .mockImplementation(((cb: (x: number, y: number, w: number, h: number) => void) =>
        cb(0, 113, 393, 657)) as never);
    try {
      const kav = watchKav();
      try {
        const r = await open();
        await r.settle();
        fireEvent(r.byTestId("chat-room-frame"), "layout", {
          nativeEvent: { layout: { x: 0, y: 0, width: 393, height: 657 } },
        });
        await waitFor(() => {
          const room = kav.seen.filter((p) => p.testID === "chat-room");
          expect(room.at(-1)?.keyboardVerticalOffset).toBe(113);
        });
      } finally {
        kav.stop();
      }
    } finally {
      spy.mockRestore();
    }
  });

  it("lets the Report sheet's content lift above the keyboard", async () => {
    const kav = watchKav();
    try {
      const r = await open();
      await r.settle();
      await userEvent.longPress(r.byTestId(`chat-post-${PID(1)}`));
      await r.settle();
      await press(r, "chat-menu-report");
      expect(r.queryByTestId("chat-report-sheet")).not.toBeNull();
      expect(
        kav.seen.some((p) => p.testID === "chat-report-sheet" && p.behavior === "padding"),
      ).toBe(true);
    } finally {
      kav.stop();
    }
  });
});
