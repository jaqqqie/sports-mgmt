/** T033 [FR-030] Avatar and ConfirmDialog primitives (ListItem's cases moved to row.test.tsx in 014). */
import { describe, expect, it, jest } from "@jest/globals";
import { userEvent } from "@testing-library/react-native";
import { Avatar, ConfirmDialog } from "@/ui";
import { expectAccessible } from "../a11y";
import { renderApp } from "../render";

describe("[FR-030] Avatar", () => {
  it("shows initials and has a required accessible label (it is not decoration)", async () => {
    const r = await renderApp(<Avatar initials="SR" label="Sam Rivera" />);
    expect(r.view.getByLabelText("Sam Rivera")).toBeTruthy();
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
