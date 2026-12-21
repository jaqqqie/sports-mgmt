/** 028 [A2] [A4] [A6] The glass fallback rule, the sheet's close decision and the sheet's close paths. */
import { describe, expect, it, jest } from "@jest/globals";
import { fireEvent, userEvent } from "@testing-library/react-native";
import { Text } from "react-native";
import { glassMode } from "@/ui/Glass";
import { Sheet } from "@/ui/Sheet";
import {
  SHEET_CLOSE_DISTANCE,
  SHEET_CLOSE_VELOCITY,
  SHEET_FLICK_MIN_DISTANCE,
  shouldCloseOnRelease,
} from "@/ui/sheetDrag";
import { renderApp } from "../render";

describe("[028 A2] glassMode", () => {
  it("blurs on iOS", () => expect(glassMode("ios", false)).toBe("blur"));
  it("is solid with Reduce Transparency on", () => expect(glassMode("ios", true)).toBe("solid"));
  it("is solid on Android, whatever the setting", () => {
    expect(glassMode("android", false)).toBe("solid");
    expect(glassMode("android", true)).toBe("solid");
  });
});

describe("[028 A4] shouldCloseOnRelease", () => {
  it("closes past the distance, however slowly", () => {
    expect(shouldCloseOnRelease(SHEET_CLOSE_DISTANCE, 0)).toBe(true);
  });
  it("stays open for a short, slow drag, and for a drag upwards", () => {
    expect(shouldCloseOnRelease(SHEET_CLOSE_DISTANCE - 1, 0.1)).toBe(false);
    expect(shouldCloseOnRelease(-200, 0)).toBe(false);
  });
  it("closes on a quick flick down, but not on a flick that barely moved", () => {
    expect(shouldCloseOnRelease(SHEET_FLICK_MIN_DISTANCE, SHEET_CLOSE_VELOCITY)).toBe(true);
    expect(shouldCloseOnRelease(2, SHEET_CLOSE_VELOCITY * 3)).toBe(false);
  });
});

describe("[028 A4] Sheet close paths", () => {
  const open = async (onClose: () => void) =>
    renderApp(
      <Sheet testID="demo" onClose={onClose}>
        <Text>Inside</Text>
      </Sheet>,
    );

  it("shows its content under the caller's test id", async () => {
    const r = await open(() => {});
    expect(r.byTestId("demo")).toBeTruthy();
    expect(r.view.getByText("Inside")).toBeTruthy();
  });

  it("the Close button calls onClose", async () => {
    const onClose = jest.fn();
    const r = await open(onClose);
    await userEvent.press(r.view.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("tapping the dimmed area calls onClose", async () => {
    const onClose = jest.fn();
    const r = await open(onClose);
    await userEvent.press(r.byTestId("demo-dim"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("Android back (the modal's request to close) calls onClose", async () => {
    const onClose = jest.fn();
    const r = await open(onClose);
    await fireEvent(r.byTestId("demo"), "requestClose");
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
