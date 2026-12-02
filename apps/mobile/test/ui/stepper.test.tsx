/**
 * T012 [FR-001] [FR-009] [FR-010] Stepper primitive (`@/ui/Stepper`, plan R9, Constitution XI): adjustable role,
 * increment/decrement actions, value text, bounds disable -/+, 44 pt targets.
 * Assumed props (T040 brief; see the T012 report): { label, value, min, max, onChange(next), format?(n) => string, testID }.
 * Ids: `<testID>-dec`, `<testID>-inc`, `<testID>-value` (plan Appendix A: division-from-dec/-inc/-value).
 */
import { describe, expect, it, jest } from "@jest/globals";
import { themeFor } from "@sm/theme";
import { act, userEvent } from "@testing-library/react-native";
import { Stepper } from "@/ui/Stepper";
import { itIsAccessible, tapSize, textOf } from "../_support";
import { renderApp } from "../render";

const grade = (n: number) => (n === 0 ? "K" : `${n}th`);

const open = (
  p: { value?: number; min?: number; max?: number; onChange?: (n: number) => void } = {},
  opts: Parameters<typeof renderApp>[1] = {},
) =>
  renderApp(
    <Stepper
      label="From"
      value={p.value ?? 3}
      min={p.min ?? 0}
      max={p.max ?? 12}
      onChange={p.onChange ?? (() => {})}
      format={grade}
      testID="st"
    />,
    opts,
  );

describe("[FR-009] adjustable role and value text", () => {
  it("is an adjustable element named by its label, whose value text is the formatted value", async () => {
    const r = await open({ value: 3 });
    const el = r.byTestId("st");
    expect(el.props.accessibilityRole).toBe("adjustable");
    expect(String(el.props.accessibilityLabel)).toContain("From");
    expect(el.props.accessibilityValue).toMatchObject({ text: "3th" });
    expect(textOf(r.byTestId("st-value"))).toBe("3th");
  });

  it("shows K for grade 0 through the formatter", async () => {
    const r = await open({ value: 0 });
    expect(textOf(r.byTestId("st-value"))).toBe("K");
    expect(r.byTestId("st").props.accessibilityValue).toMatchObject({ text: "K" });
  });

  it("offers increment and decrement accessibility actions", async () => {
    const r = await open();
    const names = (r.byTestId("st").props.accessibilityActions as Array<{ name: string }>).map(
      (a) => a.name,
    );
    expect(names).toEqual(expect.arrayContaining(["increment", "decrement"]));
  });

  it("the actions change the value by one", async () => {
    const onChange = jest.fn();
    const r = await open({ value: 5, onChange });
    const fire = (actionName: string) =>
      act(async () => {
        (r.byTestId("st").props.onAccessibilityAction as (e: unknown) => void)({
          nativeEvent: { actionName },
        });
      });
    await fire("increment");
    await fire("decrement");
    expect(onChange.mock.calls).toEqual([[6], [4]]);
  });
});

describe("[FR-009] the + and - buttons", () => {
  it("each press changes the value by one", async () => {
    const onChange = jest.fn();
    const r = await open({ value: 5, onChange });
    await userEvent.press(r.byTestId("st-inc"));
    await userEvent.press(r.byTestId("st-dec"));
    expect(onChange.mock.calls).toEqual([[6], [4]]);
  });

  it("both are named buttons with minimum tap targets", async () => {
    const r = await open();
    for (const id of ["st-inc", "st-dec"]) {
      const b = r.byTestId(id);
      expect(b.props.accessibilityRole).toBe("button");
      expect(String(b.props.accessibilityLabel ?? "").trim()).not.toBe("");
      const size = tapSize(b);
      expect(size.width).toBeGreaterThanOrEqual(themeFor("light").size.minTapTarget);
      expect(size.height).toBeGreaterThanOrEqual(themeFor("light").size.minTapTarget);
    }
  });
});

describe("[FR-009] bounds", () => {
  it("at the minimum, decrement is disabled and does nothing (button and action)", async () => {
    const onChange = jest.fn();
    const r = await open({ value: 0, min: 0, max: 12, onChange });
    expect(r.byTestId("st-dec").props.accessibilityState).toMatchObject({ disabled: true });
    expect(r.byTestId("st-inc").props.accessibilityState?.disabled).toBeFalsy();
    await userEvent.press(r.byTestId("st-dec"));
    await act(async () => {
      (r.byTestId("st").props.onAccessibilityAction as (e: unknown) => void)({
        nativeEvent: { actionName: "decrement" },
      });
    });
    expect(onChange).not.toHaveBeenCalled();
  });

  it("at the maximum, increment is disabled and does nothing (button and action)", async () => {
    const onChange = jest.fn();
    const r = await open({ value: 19, min: 3, max: 19, onChange });
    expect(r.byTestId("st-inc").props.accessibilityState).toMatchObject({ disabled: true });
    expect(r.byTestId("st-dec").props.accessibilityState?.disabled).toBeFalsy();
    await userEvent.press(r.byTestId("st-inc"));
    await act(async () => {
      (r.byTestId("st").props.onAccessibilityAction as (e: unknown) => void)({
        nativeEvent: { actionName: "increment" },
      });
    });
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("[FR-009] large text", () => {
  it("keeps value and buttons at font scale 2", async () => {
    const r = await open({ value: 4 }, { fontScale: 2 });
    expect(textOf(r.byTestId("st-value"))).toBe("4th");
    expect(r.queryByTestId("st-inc")).not.toBeNull();
  });
});

itIsAccessible("[FR-009] [Constitution XI]", "stepper", (v) => open({ value: 3 }, v));
