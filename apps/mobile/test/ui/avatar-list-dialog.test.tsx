/** T033 [FR-030] Avatar, ListItem and ConfirmDialog primitives. */
import { describe, expect, it, jest } from "@jest/globals";
import { userEvent, within } from "@testing-library/react-native";
import { Avatar, ConfirmDialog, ListItem, Text } from "@/ui";
import { LARGEST_TEXT, tapSize } from "../_support";
import { expectAccessible } from "../a11y";
import { renderApp } from "../render";

describe("[FR-030] Avatar", () => {
  it("shows initials and has a required accessible label (it is not decoration)", async () => {
    const r = await renderApp(<Avatar initials="SR" label="Sam Rivera" />);
    expect(r.view.getByLabelText("Sam Rivera")).toBeTruthy();
  });
});

describe("[FR-030] ListItem", () => {
  it("is a button with the given label when pressable, and a 44 pt target", async () => {
    const onPress = jest.fn();
    const r = await renderApp(
      <ListItem
        title="Sam Rivera"
        accessibilityLabel="Sam Rivera, managing guardian"
        onPress={onPress}
      />,
    );
    const row = r.view.getByRole("button", { name: /Sam Rivera/ });
    expect(tapSize(row).height).toBeGreaterThanOrEqual(44);
    await userEvent.press(row);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("without onPress it is not a button", async () => {
    const r = await renderApp(<ListItem title="Alice Rivera" />);
    expect(r.view.queryByRole("button")).toBeNull();
  });

  // 004 a11y-03 on the SE at the largest text: beside the text, a trailing label squeezed it into a column two letters wide.
  it.each([
    [1, false],
    [LARGEST_TEXT, true],
  ])("at font scale %s the trailing label is under the title: %s", async (fontScale, below) => {
    const r = await renderApp(
      <ListItem
        title="Fall 2027"
        subtitle="Tackle football · Oct 7, 2026 – Jan 5, 2027"
        trailing={<Text testID="status">Current</Text>}
      />,
      { fontScale },
    );
    // the text column: the nearest element holding both the title and the subtitle
    let column = r.view.getByText("Fall 2027").parent;
    while (column && within(column).queryByText(/Tackle football/) === null) column = column.parent;
    expect(column).toBeTruthy();
    expect(column ? within(column).queryByTestId("status") !== null : null).toBe(below);
  });
});

describe("[FR-030] ConfirmDialog", () => {
  it("names itself, focuses its message, offers a confirm and a cancel button, both labelled", async () => {
    const onConfirm = jest.fn();
    const onCancel = jest.fn();
    const r = await renderApp(
      <ConfirmDialog
        visible
        title="Discard changes?"
        message="You have typed changes that are not saved."
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );
    expect(r.view.getByText("Discard changes?")).toBeTruthy();
    // Focus lands on the accessible alert wrapper (its label carries title and message), not on the inner Text.
    expect(r.focus.testID()).toBe("confirm-words");
    expect(r.view.getByRole("alert").props.accessibilityLabel).toBe(
      "Discard changes? You have typed changes that are not saved.",
    );
    await userEvent.press(r.view.getByRole("button", { name: "Keep editing" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    await userEvent.press(r.view.getByRole("button", { name: "Discard" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("renders nothing when not visible", async () => {
    const r = await renderApp(
      <ConfirmDialog
        visible={false}
        title="Discard changes?"
        message="m"
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        onConfirm={() => {}}
        onCancel={() => {}}
      />,
    );
    expect(r.view.queryByText("Discard changes?")).toBeNull();
  });

  it("passes expectAccessible light and dark", async () => {
    for (const scheme of ["light", "dark"] as const) {
      await expectAccessible(
        await renderApp(
          <ConfirmDialog
            visible
            title="Discard changes?"
            message="m"
            confirmLabel="Discard"
            cancelLabel="Keep editing"
            onConfirm={() => {}}
            onCancel={() => {}}
          />,
          { scheme },
        ),
      );
    }
  });
});
