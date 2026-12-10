/**
 * 014 T004 [US1] [FR-004] [FR-005] [FR-006] Placeholder, EmptyState and ErrorBox (via LoadError), plan D4-D6.
 * Props and ids this file pins (the implementer matches them):
 *  - Placeholder: `rows?: number` (default 3), `kind?: "rows" | "card"` (default "rows"). Wrapper testID `placeholder`
 *    (accessible, label "Loading", polite live region); each row shape testID `placeholder-row`; a card shape `placeholder-card`.
 *    Shapes are hidden from accessibility.
 *  - EmptyState: `title`, `body?`, `action?: { label, onPress }`, `testID` (carried by the element that holds the title text).
 *  - ErrorBox: `message`, `onRetry?`; testID `banner`, retry button testID `banner-retry`, label "Try again".
 *  - LoadError({ error, onRetry }) renders ErrorBox; messages and the 404 rule are today's (OFFLINE_MESSAGE etc.).
 */
import { describe, expect, it, jest } from "@jest/globals";
import { themeFor } from "@sm/theme";
import { userEvent } from "@testing-library/react-native";
import type { TestInstance } from "test-renderer";
import { ApiError, NetworkError } from "@/api/client";
import {
  GENERIC_MESSAGE,
  LoadError,
  OFFLINE_MESSAGE,
  RATE_LIMITED_MESSAGE,
} from "@/features/common/errors";
import { EmptyState, ErrorBox, Placeholder, Text } from "@/ui";
import { LARGEST_TEXT, styleOf, tapSize, textOf } from "../_support";
import { expectAccessible } from "../a11y";
import { renderApp, VARIANTS } from "../render";

const hidden = (n: TestInstance | null): boolean => {
  for (let cur = n; cur; cur = cur.parent) {
    const p = cur.props;
    if (
      p.accessibilityElementsHidden === true ||
      p["aria-hidden"] === true ||
      p.importantForAccessibility === "no-hide-descendants" ||
      p.accessible === false
    )
      return true;
  }
  return false;
};
const live = (n: TestInstance) =>
  n.props.accessibilityLiveRegion === "polite" || n.props.accessibilityLiveRegion === "assertive";

describe("[FR-004] Placeholder", () => {
  it("rows={n} draws n row shapes under one 'Loading' label", async () => {
    for (const n of [1, 3, 5]) {
      const r = await renderApp(<Placeholder rows={n} />);
      expect(r.view.queryAllByTestId("placeholder-row")).toHaveLength(n);
      expect(r.view.queryAllByLabelText("Loading")).toHaveLength(1);
    }
  });

  it("kind='card' draws one card shape and no row shapes", async () => {
    const r = await renderApp(<Placeholder kind="card" />);
    expect(r.view.queryAllByTestId("placeholder-card")).toHaveLength(1);
    expect(r.view.queryAllByTestId("placeholder-row")).toHaveLength(0);
    expect(r.view.queryAllByLabelText("Loading")).toHaveLength(1);
  });

  it("the wrapper is one accessible element labelled 'Loading' in a polite live region", async () => {
    const r = await renderApp(<Placeholder rows={3} />);
    const wrapper = r.byTestId("placeholder");
    expect(wrapper.props.accessible).toBe(true);
    expect(wrapper.props.accessibilityLabel).toBe("Loading");
    expect(wrapper.props.accessibilityLiveRegion).toBe("polite");
  });

  it("the shapes are hidden from accessibility and carry no label or role (announced once, not per shape)", async () => {
    const r = await renderApp(<Placeholder rows={4} />);
    for (const shape of r.view.getAllByTestId("placeholder-row")) {
      expect(hidden(shape)).toBe(true);
      expect(shape.props.accessibilityLabel).toBeUndefined();
      expect(shape.props.accessibilityRole).toBeUndefined();
    }
    expect(textOf(r.byTestId("placeholder"))).toBe("");
  });

  it("announces 'Loading' once when it appears (iOS ignores live regions)", async () => {
    const r = await renderApp(<Placeholder rows={2} />);
    expect(r.announcements.filter((a) => a === "Loading")).toHaveLength(1);
  });

  it("is still: no animation (reduced motion needs nothing special)", async () => {
    const r = await renderApp(<Placeholder rows={2} />);
    expect(JSON.stringify(r.view.toJSON())).not.toMatch(/transform|Animated|opacity":\{/);
  });

  it("takes its colour from the theme, light and dark", async () => {
    for (const scheme of ["light", "dark"] as const) {
      const r = await renderApp(<Placeholder rows={1} />, { scheme });
      const colour = styleOf(r.byTestId("placeholder-row")).backgroundColor;
      expect(typeof colour).toBe("string");
      // the theme's `placeholder` role (the border tone at 40%).
      expect(colour).toBe(themeFor(scheme).color.placeholder);
    }
  });

  it("is the height of a row at the current font scale (at 2x not shorter than at 1x)", async () => {
    const heightAt = async (fontScale: number) => {
      const r = await renderApp(<Placeholder rows={1} />, { fontScale });
      const s = styleOf(r.byTestId("placeholder-row"));
      return Number(s.height ?? s.minHeight ?? 0);
    };
    const small = await heightAt(1);
    const big = await heightAt(LARGEST_TEXT);
    expect(small).toBeGreaterThanOrEqual(44);
    expect(big).toBeGreaterThanOrEqual(small);
  });
});

describe("[FR-005] EmptyState", () => {
  it("the title is on the element that carries the test id (phone tests read the id and its words)", async () => {
    const r = await renderApp(
      <EmptyState testID="kids-empty" title="No children yet" body="Add a child to start." />,
    );
    expect(textOf(r.byTestId("kids-empty"))).toContain("No children yet");
    expect(r.view.getByText("No children yet")).toBeTruthy();
    expect(r.view.getByText("Add a child to start.")).toBeTruthy();
  });

  it("the test id element holds the title text itself (not only a wrapper that also has the body)", async () => {
    const r = await renderApp(
      <EmptyState testID="roster-empty" title="No players yet" body="Add players from sign-ups." />,
    );
    expect(textOf(r.byTestId("roster-empty")).trim()).toBe("No players yet");
  });

  it("a title alone is enough: no body text and no button", async () => {
    const r = await renderApp(<EmptyState testID="x-empty" title="Nothing yet." />);
    expect(r.view.queryByRole("button")).toBeNull();
    expect(textOf(r.view.container).trim()).toBe("Nothing yet.");
  });

  it("an action is a labelled 44 pt button that calls onPress", async () => {
    const onPress = jest.fn();
    const r = await renderApp(
      <EmptyState
        testID="x-empty"
        title="No seasons yet"
        action={{ label: "Add a season", onPress }}
      />,
    );
    const button = r.view.getByRole("button", { name: "Add a season" });
    expect(tapSize(button).height).toBeGreaterThanOrEqual(44);
    await userEvent.press(button);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  for (const v of VARIANTS) {
    it(`passes expectAccessible (${v.label}, largest text)`, async () => {
      await expectAccessible(
        await renderApp(
          <EmptyState
            testID="x-empty"
            title="No seasons yet"
            body="Add a season to start registration and teams."
            action={{ label: "Add a season", onPress: () => {} }}
          />,
          { scheme: v.scheme, viewport: v.viewport, fontScale: LARGEST_TEXT },
        ),
      );
    });
  }
});

describe("[FR-006] ErrorBox via LoadError", () => {
  const SHOWN: Array<[string, unknown, string]> = [
    ["offline", new NetworkError(), OFFLINE_MESSAGE],
    ["generic", new ApiError(500, "internal"), GENERIC_MESSAGE],
    ["rate limited", new ApiError(429, "rate_limited"), RATE_LIMITED_MESSAGE],
  ];

  it.each(SHOWN)(
    "%s: today's message in an alert box with a live region",
    async (_n, error, message) => {
      const r = await renderApp(<LoadError error={error} onRetry={() => {}} />);
      const box = r.byTestId("banner");
      expect(textOf(box)).toContain(message);
      expect(box.props.accessibilityRole === "alert" || box.props.role === "alert").toBe(true);
      expect(live(box)).toBe(true);
    },
  );

  it("the words are the canvas's: 'Try again', not 'Retry'", async () => {
    const r = await renderApp(<LoadError error={new NetworkError()} onRetry={() => {}} />);
    expect(r.view.getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(r.view.queryByText("Retry")).toBeNull();
    expect(r.byTestId("banner-retry")).toBeTruthy();
  });

  it("'Try again' calls onRetry (the screen refetches) and is a 44 pt target", async () => {
    const onRetry = jest.fn();
    const r = await renderApp(<LoadError error={new NetworkError()} onRetry={onRetry} />);
    const button = r.byTestId("banner-retry");
    expect(tapSize(button).height).toBeGreaterThanOrEqual(44);
    await userEvent.press(button);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("a 404 renders nothing, as today", async () => {
    const r = await renderApp(
      <LoadError error={new ApiError(404, "not_found")} onRetry={() => {}} />,
    );
    expect(r.queryByTestId("banner")).toBeNull();
    expect(r.queryByTestId("banner-retry")).toBeNull();
    // paired with a shown case in the same test: the same screen with another error does show the box
    const other = await renderApp(
      <LoadError error={new ApiError(500, "internal")} onRetry={() => {}} />,
    );
    expect(other.queryByTestId("banner")).not.toBeNull();
  });

  it("ErrorBox: danger border on a surface, no button without onRetry", async () => {
    for (const scheme of ["light", "dark"] as const) {
      const t = themeFor(scheme);
      const r = await renderApp(<ErrorBox message="Something went wrong. Try again." />, {
        scheme,
      });
      const s = styleOf(r.byTestId("banner"));
      expect(s.borderColor).toBe(t.color.danger);
      expect(s.backgroundColor).toBe(t.color.surface);
      expect(r.view.queryByRole("button")).toBeNull();
    }
  });

  for (const v of VARIANTS) {
    it(`passes expectAccessible (${v.label}, largest text)`, async () => {
      await expectAccessible(
        await renderApp(<ErrorBox message="You're offline." onRetry={() => {}} />, {
          scheme: v.scheme,
          viewport: v.viewport,
          fontScale: LARGEST_TEXT,
        }),
      );
    });
  }
});

describe("[FR-004] Placeholder passes expectAccessible", () => {
  for (const v of VARIANTS) {
    it(v.label, async () => {
      await expectAccessible(
        await renderApp(
          <>
            <Placeholder rows={3} />
            <Text>Heading stays</Text>
          </>,
          { scheme: v.scheme, viewport: v.viewport },
        ),
      );
    });
  }
});
