/** T033 [FR-030] TextField primitive: label required, error announced, Dynamic Type, token styling. */
import { describe, expect, it } from "@jest/globals";
import { themeFor } from "@sm/theme";
import { userEvent } from "@testing-library/react-native";
import { TextField } from "@/ui";
import { styleOf, tapSize } from "../_support";
import { expectAccessible } from "../a11y";
import { renderApp } from "../render";

describe("[FR-030] TextField", () => {
  it("is findable by its label and carries typed text", async () => {
    let value = "";
    const r = await renderApp(
      <TextField label="First name" value="" onChangeText={(t: string) => (value = t)} />,
    );
    await userEvent.type(r.view.getByLabelText("First name"), "Sam");
    expect(value.length).toBeGreaterThan(0);
  });

  it("meets the 44 pt target", async () => {
    const r = await renderApp(<TextField label="Email" value="" onChangeText={() => {}} />);
    expect(tapSize(r.view.getByLabelText("Email")).height).toBeGreaterThanOrEqual(44);
  });

  it("shows an error as announced text tied to the field", async () => {
    const r = await renderApp(
      <TextField label="Email" value="x" onChangeText={() => {}} error="Enter a valid email" />,
    );
    const msg = r.view.getByText("Enter a valid email");
    const announced =
      msg.props.accessibilityRole === "alert" ||
      msg.props.role === "alert" ||
      msg.props.accessibilityLiveRegion === "polite" ||
      msg.props.accessibilityLiveRegion === "assertive";
    expect(announced).toBe(true);
    expect(styleOf(msg).color).toBe(themeFor("light").color.danger);
  });

  it("[T101] an error is in the accessible name or in the hint, never both", async () => {
    const field = (errorInLabel: boolean) =>
      renderApp(
        <TextField
          testID="place"
          label="Place"
          value=""
          onChangeText={() => {}}
          error="Enter a place"
          hint="Where it is"
          errorInLabel={errorInLabel}
        />,
      ).then((r) => r.byTestId("place").props as Record<string, unknown>);
    const inLabel = await field(true);
    expect(inLabel.accessibilityLabel).toBe("Place. Enter a place");
    expect(inLabel.accessibilityHint).toBe("Where it is");
    const inHint = await field(false);
    expect(inHint.accessibilityLabel).toBe("Place");
    expect(inHint.accessibilityHint).toBe("Enter a place");
  });

  it("does not disable font scaling", async () => {
    const r = await renderApp(<TextField label="Email" value="" onChangeText={() => {}} />);
    const input = r.view.getByLabelText("Email");
    expect(input.props.allowFontScaling).not.toBe(false);
  });

  it("label is a required prop (compile-time)", () => {
    const _never = () => (
      // @ts-expect-error `label` is required
      <TextField value="" onChangeText={() => {}} />
    );
    void _never;
  });

  it("passes expectAccessible in light and dark, with and without an error", async () => {
    for (const scheme of ["light", "dark"] as const) {
      await expectAccessible(
        await renderApp(<TextField label="Email" value="" onChangeText={() => {}} />, { scheme }),
      );
      await expectAccessible(
        await renderApp(<TextField label="Email" value="x" onChangeText={() => {}} error="Bad" />, {
          scheme,
        }),
      );
    }
  });
});
