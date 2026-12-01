/** T033 [FR-030] [FR-032] Button and IconButton primitives (contracts/theme-tokens.md "Mobile usage"). */
import { describe, expect, it, jest } from "@jest/globals";
import { themeFor } from "@sm/theme";
import { userEvent } from "@testing-library/react-native";
import { Button, IconButton } from "@/ui";
import { styleOf, tapSize } from "../_support";
import { expectAccessible } from "../a11y";
import { renderApp } from "../render";

describe("[FR-030] Button", () => {
  it("is a button whose accessible name is its label", async () => {
    const r = await renderApp(<Button label="Continue" onPress={() => {}} />);
    expect(r.view.getByRole("button", { name: "Continue" })).toBeTruthy();
  });

  it("meets the 44 pt tap target (minHeight/minWidth or hitSlop)", async () => {
    const r = await renderApp(<Button label="OK" onPress={() => {}} />);
    const size = tapSize(r.view.getByRole("button", { name: "OK" }));
    expect(size.height).toBeGreaterThanOrEqual(themeFor("light").size.minTapTarget);
    expect(size.width).toBeGreaterThanOrEqual(themeFor("light").size.minTapTarget);
  });

  it("calls onPress when pressed and not when disabled", async () => {
    const onPress = jest.fn();
    const r = await renderApp(
      <>
        <Button label="Go" onPress={onPress} />
        <Button label="Stop" onPress={onPress} disabled />
      </>,
    );
    await userEvent.press(r.view.getByRole("button", { name: "Go" }));
    expect(onPress).toHaveBeenCalledTimes(1);
    const stop = r.view.getByRole("button", { name: "Stop" });
    expect(stop.props.accessibilityState?.disabled ?? stop.props["aria-disabled"]).toBe(true);
    await userEvent.press(stop);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("[FR-032] takes its colours from the theme tokens, light and dark (primary uses accent; danger uses danger)", async () => {
    for (const scheme of ["light", "dark"] as const) {
      const t = themeFor(scheme);
      const r = await renderApp(
        <>
          <Button label="Save" onPress={() => {}} />
          <Button label="Remove" variant="danger" onPress={() => {}} />
        </>,
        { scheme },
      );
      expect(styleOf(r.view.getByRole("button", { name: "Save" })).backgroundColor).toBe(
        t.color.accent,
      );
      expect(styleOf(r.view.getByRole("button", { name: "Remove" })).backgroundColor).toBe(
        t.color.danger,
      );
    }
  });

  it("label is a required prop (compile-time)", () => {
    const _never = () => (
      // @ts-expect-error `label` is required so every button has an accessible name
      <Button onPress={() => {}} />
    );
    void _never;
  });

  it("passes expectAccessible in light and dark", async () => {
    for (const scheme of ["light", "dark"] as const) {
      await expectAccessible(
        await renderApp(<Button label="Continue" onPress={() => {}} />, { scheme }),
      );
    }
  });
});

describe("[FR-030] IconButton", () => {
  it("has a role and the required label as its name, and a 44 pt target", async () => {
    const r = await renderApp(<IconButton icon="close" label="Close" onPress={() => {}} />);
    const b = r.view.getByRole("button", { name: "Close" });
    expect(tapSize(b).height).toBeGreaterThanOrEqual(44);
    expect(tapSize(b).width).toBeGreaterThanOrEqual(44);
  });
});
