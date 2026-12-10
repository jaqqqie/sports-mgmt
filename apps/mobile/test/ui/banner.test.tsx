/** T033 [FR-030] Banner primitive (offline and error) and Retry; spec edge case "No connection". */
import { describe, expect, it, jest } from "@jest/globals";
import { themeFor } from "@sm/theme";
import { userEvent } from "@testing-library/react-native";
import { Banner } from "@/ui";
import { styleOf } from "../_support";
import { expectAccessible } from "../a11y";
import { renderApp } from "../render";

describe("Banner", () => {
  it("[FR-030] an offline banner is announced (live region or alert) and says what happened", async () => {
    const r = await renderApp(
      <Banner kind="offline" message="You're offline. Check your connection." onRetry={() => {}} />,
    );
    const b = r.byTestId("banner");
    const live =
      b.props.accessibilityLiveRegion === "polite" ||
      b.props.accessibilityLiveRegion === "assertive" ||
      b.props.accessibilityRole === "alert" ||
      b.props.role === "alert";
    expect(live).toBe(true);
    expect(r.view.getByText("You're offline. Check your connection.")).toBeTruthy();
  });

  it("[FR-030] Try again is a labelled button that calls onRetry", async () => {
    const onRetry = jest.fn();
    const r = await renderApp(<Banner kind="offline" message="Offline" onRetry={onRetry} />);
    await userEvent.press(r.view.getByRole("button", { name: /try again/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("without onRetry there is no Try again button", async () => {
    const r = await renderApp(<Banner kind="error" message="Something went wrong" />);
    expect(r.view.queryByRole("button", { name: /try again/i })).toBeNull();
  });

  it("[FR-032] an error banner uses the danger token for its accent, light and dark", async () => {
    for (const scheme of ["light", "dark"] as const) {
      const r = await renderApp(<Banner kind="error" message="Something went wrong" />, { scheme });
      const s = styleOf(r.byTestId("banner"));
      expect([s.backgroundColor, s.borderColor]).toContain(themeFor(scheme).color.danger);
    }
  });

  it("[FR-030] passes expectAccessible light and dark", async () => {
    for (const scheme of ["light", "dark"] as const) {
      await expectAccessible(
        await renderApp(<Banner kind="offline" message="Offline" onRetry={() => {}} />, { scheme }),
      );
    }
  });
});
