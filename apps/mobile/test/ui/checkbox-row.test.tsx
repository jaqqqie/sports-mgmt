/**
 * T012 [US4-1] [FR-008] [SC-007] CheckboxRow primitive (`@/ui`, in `src/ui/Choice.tsx`): the "Also copy team names (8 teams)"
 * checkbox of wizard step 2. Plan research R9 / Appendix A: role `checkbox`, `accessibilityState.checked`, tokens only,
 * the `testID` goes on the pressable, at least the minimum tap target.
 *
 * Props (the plan names the primitive, not its props; read from T040's `src/ui/Choice.tsx`): `label` (required, also the accessible
 * name), `description?` (visible line, also the accessibility hint), `checked: boolean`, `onChange(next: boolean)`,
 * `disabled?`, `testID?`.
 */
import { describe, expect, it, jest } from "@jest/globals";
import { themeFor } from "@sm/theme";
import { userEvent } from "@testing-library/react-native";
import { CheckboxRow } from "@/ui";
import { allText, tapSize } from "../_support";
import { expectAccessible } from "../a11y";
import { renderApp } from "../render";

const LABEL = "Also copy team names (8 teams)";
const HINT = "Names only. Archived teams aren't copied.";

const Row = ({
  checked,
  onChange = () => {},
}: {
  checked: boolean;
  onChange?: (next: boolean) => void;
}) => (
  <CheckboxRow
    label={LABEL}
    description={HINT}
    checked={checked}
    onChange={onChange}
    testID="season-new-copy-teams"
  />
);

describe("[US4-1] CheckboxRow: what it exposes", () => {
  it("is a checkbox named by its label, with the description as its hint and visible text", async () => {
    const r = await renderApp(<Row checked />);
    const box = r.view.getByRole("checkbox", { name: LABEL });
    expect(box).toBeTruthy();
    expect(box.props.accessibilityHint).toBe(HINT);
    expect(allText(r)).toContain(HINT);
    expect(allText(r)).toContain(LABEL);
  });

  it("is not a switch (004's SwitchRow is; a checkbox is what the spec draws)", async () => {
    const r = await renderApp(<Row checked />);
    expect(r.view.queryByRole("switch")).toBeNull();
  });

  it("exposes the checked state, on and off", async () => {
    const on = await renderApp(<Row checked />);
    expect(on.view.getByRole("checkbox", { name: LABEL }).props.accessibilityState).toMatchObject({
      checked: true,
    });
    const off = await renderApp(<Row checked={false} />);
    expect(off.view.getByRole("checkbox", { name: LABEL }).props.accessibilityState).toMatchObject({
      checked: false,
    });
  });

  it("puts its testID on the pressable", async () => {
    const r = await renderApp(<Row checked />);
    expect(r.view.getByTestId("season-new-copy-teams").props.accessibilityRole).toBe("checkbox");
  });

  it("works without a description", async () => {
    const r = await renderApp(
      <CheckboxRow label="Remember me" checked={false} onChange={() => {}} testID="cb" />,
    );
    expect(r.view.getByRole("checkbox", { name: "Remember me" })).toBeTruthy();
  });
});

describe("[US4-1] CheckboxRow: pressing", () => {
  it("toggles to the opposite value: ticked -> false, unticked -> true", async () => {
    const onChange = jest.fn();
    const ticked = await renderApp(<Row checked onChange={onChange} />);
    await userEvent.press(ticked.view.getByTestId("season-new-copy-teams"));
    expect(onChange).toHaveBeenLastCalledWith(false);
    const unticked = await renderApp(<Row checked={false} onChange={onChange} />);
    await userEvent.press(unticked.view.getByTestId("season-new-copy-teams"));
    expect(onChange).toHaveBeenLastCalledWith(true);
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it("does nothing when disabled", async () => {
    const onChange = jest.fn();
    const r = await renderApp(
      <CheckboxRow label="Off" checked={false} onChange={onChange} disabled testID="cb-disabled" />,
    );
    await userEvent.press(r.view.getByTestId("cb-disabled"));
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("[SC-007] CheckboxRow: accessibility", () => {
  it("meets the minimum tap target from the tokens", async () => {
    const r = await renderApp(<Row checked />);
    const size = tapSize(r.view.getByTestId("season-new-copy-teams"));
    expect(size.height).toBeGreaterThanOrEqual(themeFor("light").size.minTapTarget);
    expect(size.width).toBeGreaterThanOrEqual(themeFor("light").size.minTapTarget);
  });

  it("keeps its label at large Dynamic Type", async () => {
    const r = await renderApp(<Row checked />, { fontScale: 2 });
    expect(r.view.getByRole("checkbox", { name: LABEL })).toBeTruthy();
    await expectAccessible(r);
  });

  it("passes expectAccessible in light and dark, checked and unchecked, phone and iPad", async () => {
    for (const scheme of ["light", "dark"] as const) {
      for (const viewport of ["phone", "ipad"] as const) {
        for (const checked of [true, false]) {
          await expectAccessible(await renderApp(<Row checked={checked} />, { scheme, viewport }));
        }
      }
    }
  });

  it("label is a required prop (compile-time)", () => {
    const _never = () => (
      // @ts-expect-error `label` is required so every checkbox has an accessible name
      <CheckboxRow checked onChange={() => {}} />
    );
    void _never;
  });
});
