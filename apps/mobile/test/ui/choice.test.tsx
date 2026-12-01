/** T074 [FR-030] [FR-032] RadioGroup / RadioOption / SwitchRow primitives, and Button's forwarded ref. */
import { describe, expect, it, jest } from "@jest/globals";
import { themeFor } from "@sm/theme";
import { userEvent } from "@testing-library/react-native";
import { createRef } from "react";
import { Button, RadioGroup, RadioOption, SwitchRow } from "@/ui";
import { tapSize } from "../_support";
import { expectAccessible } from "../a11y";
import { renderApp } from "../render";

const Group = ({ value, onPress = () => {} }: { value: string | null; onPress?: () => void }) => (
  <RadioGroup label="Relationship" testID="group">
    <RadioOption label="Mother" selected={value === "mother"} onPress={onPress} testID="r-mother" />
    <RadioOption label="Father" selected={value === "father"} onPress={onPress} testID="r-father" />
  </RadioGroup>
);

describe("[FR-030] RadioGroup / RadioOption", () => {
  it("exposes a named radiogroup of radios named by their labels", async () => {
    const r = await renderApp(<Group value={null} />);
    expect(r.view.getByTestId("group").props.accessibilityRole).toBe("radiogroup");
    expect(r.view.getByTestId("group").props.accessibilityLabel).toBe("Relationship");
    expect(r.view.getByRole("radio", { name: "Mother" })).toBeTruthy();
    expect(r.view.getByRole("radio", { name: "Father" })).toBeTruthy();
  });

  it("exposes the selected state to accessibility, on the chosen option only", async () => {
    const r = await renderApp(<Group value="father" />);
    const mother = r.view.getByRole("radio", { name: "Mother" }).props.accessibilityState;
    const father = r.view.getByRole("radio", { name: "Father" }).props.accessibilityState;
    expect(father).toMatchObject({ selected: true, checked: true });
    expect(mother).toMatchObject({ selected: false, checked: false });
  });

  it("calls onPress when tapped", async () => {
    const onPress = jest.fn();
    const r = await renderApp(<Group value={null} onPress={onPress} />);
    await userEvent.press(r.view.getByTestId("r-mother"));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("meets the 44 pt tap target", async () => {
    const r = await renderApp(<Group value={null} />);
    const size = tapSize(r.view.getByTestId("r-mother"));
    expect(size.height).toBeGreaterThanOrEqual(themeFor("light").size.minTapTarget);
    expect(size.width).toBeGreaterThanOrEqual(themeFor("light").size.minTapTarget);
  });

  it("keeps its label at large Dynamic Type", async () => {
    const r = await renderApp(<Group value="mother" />, { fontScale: 2 });
    expect(r.view.getByRole("radio", { name: "Mother" })).toBeTruthy();
    await expectAccessible(r);
  });

  it("label is a required prop (compile-time)", () => {
    const _never = () => (
      // @ts-expect-error `label` is required so every option has an accessible name
      <RadioOption selected onPress={() => {}} />
    );
    void _never;
  });

  it("passes expectAccessible in light and dark", async () => {
    for (const scheme of ["light", "dark"] as const) {
      await expectAccessible(await renderApp(<Group value="mother" />, { scheme }));
    }
  });
});

const Row = ({ value, onChange }: { value: boolean; onChange: (n: boolean) => void }) => (
  <SwitchRow
    label="Notifications"
    description="Updates about your children."
    value={value}
    onValueChange={onChange}
    testID="sw"
  />
);

describe("[FR-030] SwitchRow", () => {
  it("is a switch named by its label with its state exposed", async () => {
    const r = await renderApp(<Row value onChange={() => {}} />);
    const sw = r.view.getByRole("switch", { name: "Notifications" });
    expect(sw.props.accessibilityState).toMatchObject({ checked: true });
    expect(sw.props.accessibilityHint).toBe("Updates about your children.");
  });

  it("toggles to the opposite value when tapped, and not when disabled", async () => {
    const onChange = jest.fn();
    const r = await renderApp(
      <>
        <Row value={false} onChange={onChange} />
        <SwitchRow label="Off" value={false} onValueChange={onChange} disabled testID="sw2" />
      </>,
    );
    await userEvent.press(r.view.getByTestId("sw"));
    expect(onChange).toHaveBeenCalledWith(true);
    await userEvent.press(r.view.getByTestId("sw2"));
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("meets the 44 pt tap target and scales with Dynamic Type", async () => {
    const r = await renderApp(<Row value={false} onChange={() => {}} />, { fontScale: 2 });
    expect(tapSize(r.view.getByTestId("sw")).height).toBeGreaterThanOrEqual(44);
    await expectAccessible(r);
  });

  it("passes expectAccessible in light and dark", async () => {
    for (const scheme of ["light", "dark"] as const) {
      await expectAccessible(await renderApp(<Row value onChange={() => {}} />, { scheme }));
    }
  });
});

describe("Button ref", () => {
  it("forwards a ref to the pressable", async () => {
    const ref = createRef<unknown>();
    await renderApp(<Button ref={ref as never} label="Unlock" onPress={() => {}} />);
    expect(ref.current).toBeTruthy();
  });
});
