/**
 * 014 T002 [US1] [FR-001] [FR-002] Row (`@/ui`), plan D2: the one row, replacing ListItem and PressableRow.
 * Props this file pins: title, subtitle?, eyebrow? {text, testID?}, subtitleTestID?, leading?, trailing?,
 * status? {tone, text, testID?}, chevron? (default true, only with onPress), onPress?, testID?, accessibilityLabel?,
 * children? (the three PressableRow users draw their own lines). The label rule is ListItem's today:
 * `accessibilityLabel ?? (subtitle ? "title, subtitle" : "title")`.
 */
import { describe, expect, it, jest } from "@jest/globals";
import { userEvent, within } from "@testing-library/react-native";
import type { TestInstance } from "test-renderer";
import { Row, Text } from "@/ui";
import { LARGEST_TEXT, tapSize } from "../_support";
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
const hasSvg = (r: Awaited<ReturnType<typeof renderApp>>) =>
  /RNSVG|Svg/i.test(JSON.stringify(r.view.toJSON()));
/** The text column: the nearest element holding both the title and the subtitle. */
function columnOf(r: Awaited<ReturnType<typeof renderApp>>, title: string, subtitle: RegExp) {
  let column = r.view.getByText(title).parent;
  while (column && within(column).queryByText(subtitle) === null) column = column.parent;
  return column;
}

describe("[FR-001] Row parts", () => {
  it("draws title, subtitle, eyebrow, leading, trailing, status and children", async () => {
    const r = await renderApp(
      <Row
        title="Fall 2027"
        subtitle="Tackle football · Oct 7, 2026 – Jan 5, 2027"
        eyebrow={{ text: "Next up", testID: "eyebrow" }}
        subtitleTestID="sub"
        leading={<Text testID="lead">L</Text>}
        trailing={<Text testID="trail">7 teams</Text>}
        status={{ tone: "positive", text: "Current", testID: "status" }}
      >
        <Text testID="extra">Own line</Text>
      </Row>,
    );
    for (const id of ["eyebrow", "sub", "lead", "trail", "status", "extra"])
      expect(r.queryByTestId(id)).not.toBeNull();
    expect(r.view.getByText("Fall 2027")).toBeTruthy();
    expect(r.view.getByText("Current")).toBeTruthy();
    expect(r.view.getByText("Next up")).toBeTruthy();
  });

  it("the test id lands on the row, so a screen test finds it by id", async () => {
    const r = await renderApp(<Row title="Sam Rivera" testID="kid-row-1" onPress={() => {}} />);
    expect(r.byTestId("kid-row-1").props.accessibilityLabel).toBe("Sam Rivera");
  });

  it("a pressable row draws a chevron icon, not the '›' glyph; chevron={false} and plain rows draw none", async () => {
    const withChevron = await renderApp(<Row title="A" onPress={() => {}} />);
    expect(hasSvg(withChevron)).toBe(true);
    expect(JSON.stringify(withChevron.view.toJSON())).not.toContain("›");
    expect(hasSvg(await renderApp(<Row title="A" onPress={() => {}} chevron={false} />))).toBe(
      false,
    );
    expect(hasSvg(await renderApp(<Row title="A" />))).toBe(false);
  });

  it("the chevron is hidden from accessibility (it is not read out)", async () => {
    const r = await renderApp(<Row title="Fall 2027" onPress={() => {}} testID="row" />);
    expect(r.view.queryAllByLabelText(/chevron/i)).toHaveLength(0);
    expect(r.byTestId("row").props.accessibilityLabel).toBe("Fall 2027");
  });
});

describe("[FR-002] Row behaviour and label", () => {
  it("with onPress it is a button with a 44 pt target that calls onPress", async () => {
    const onPress = jest.fn();
    const r = await renderApp(<Row title="Sam Rivera" onPress={onPress} />);
    const row = r.view.getByRole("button", { name: /Sam Rivera/ });
    expect(tapSize(row).height).toBeGreaterThanOrEqual(44);
    await userEvent.press(row);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("without onPress it is not a button", async () => {
    const r = await renderApp(<Row title="Alice Rivera" status={{ tone: "info", text: "New" }} />);
    expect(r.view.queryByRole("button")).toBeNull();
  });

  it("the default label is 'title, subtitle'; with no subtitle just the title", async () => {
    const a = await renderApp(
      <Row title="Fall 2027" subtitle="Oct 7 – Jan 5" testID="row" onPress={() => {}} />,
    );
    expect(a.byTestId("row").props.accessibilityLabel).toBe("Fall 2027, Oct 7 – Jan 5");
    const b = await renderApp(<Row title="Fall 2027" testID="row" onPress={() => {}} />);
    expect(b.byTestId("row").props.accessibilityLabel).toBe("Fall 2027");
  });

  it("a status word is not added to the default label (the caller puts it there when it matters)", async () => {
    const r = await renderApp(
      <Row
        title="Fall 2027"
        subtitle="Oct 7 – Jan 5"
        status={{ tone: "positive", text: "Current" }}
        testID="row"
        onPress={() => {}}
      />,
    );
    expect(r.byTestId("row").props.accessibilityLabel).toBe("Fall 2027, Oct 7 – Jan 5");
  });

  it("the caller's label wins, on a button and on a plain row", async () => {
    const a = await renderApp(
      <Row
        title="Ashley Moore"
        accessibilityLabel="Ashley Moore · Head coach · invite pending"
        testID="r"
        onPress={() => {}}
      />,
    );
    expect(a.byTestId("r").props.accessibilityLabel).toBe(
      "Ashley Moore · Head coach · invite pending",
    );
    const b = await renderApp(
      <Row title="Sam Rivera" accessibilityLabel="Sam Rivera, managing guardian" testID="r" />,
    );
    expect(b.byTestId("r").props.accessibilityLabel).toBe("Sam Rivera, managing guardian");
  });

  it("the visual status label is hidden from accessibility, so nothing is read twice", async () => {
    const r = await renderApp(
      <Row
        title="Ashley Moore"
        accessibilityLabel="Ashley Moore · Head coach · invite pending"
        status={{ tone: "warning", text: "Invite pending", testID: "status" }}
        onPress={() => {}}
      />,
    );
    expect(hidden(r.byTestId("status"))).toBe(true);
  });
});

describe("[FR-001] Row at large text (004 a11y-03, spec AS6)", () => {
  const sub = /Tackle football/;
  it.each([
    [1, false],
    [1.3, true],
    [LARGEST_TEXT, true],
  ])("at font scale %s the trailing part is under the title: %s", async (fontScale, below) => {
    const r = await renderApp(
      <Row
        title="Fall 2027"
        subtitle="Tackle football · Oct 7, 2026 – Jan 5, 2027"
        trailing={<Text testID="trail">7 teams</Text>}
      />,
      { fontScale },
    );
    const column = columnOf(r, "Fall 2027", sub);
    expect(column).toBeTruthy();
    expect(column ? within(column).queryByTestId("trail") !== null : null).toBe(below);
  });

  it.each([
    [1, false],
    [1.3, true],
    [LARGEST_TEXT, true],
  ])("at font scale %s the status label is under the title: %s", async (fontScale, below) => {
    const r = await renderApp(
      <Row
        title="Fall 2027"
        subtitle="Tackle football · Oct 7, 2026 – Jan 5, 2027"
        status={{ tone: "positive", text: "Current", testID: "status" }}
      />,
      { fontScale },
    );
    const column = columnOf(r, "Fall 2027", sub);
    expect(column).toBeTruthy();
    expect(column ? within(column).queryByTestId("status") !== null : null).toBe(below);
  });

  it("row text caps at 2x (the canvas rule; the lint floor is 2)", async () => {
    const r = await renderApp(
      <Row
        title="Fall 2027"
        subtitle="Oct 7 – Jan 5"
        eyebrow={{ text: "Next up" }}
        status={{ tone: "positive", text: "Current" }}
      />,
    );
    for (const text of ["Fall 2027", "Oct 7 – Jan 5", "Next up", "Current"])
      expect(r.view.getByText(text).props.maxFontSizeMultiplier).toBe(2);
  });

  it("the 2x cap reaches children, stacked text and trailing", async () => {
    const r = await renderApp(
      <>
        <Row accessibilityLabel="Own lines" trailing={<Text testID="trail">7 teams</Text>}>
          <Text testID="child">Own line</Text>
        </Row>
        <Row stacked title="Noah Adams" subtitle="Grade 3 · Age 8" />
      </>,
    );
    expect(r.byTestId("child").props.maxFontSizeMultiplier).toBe(2);
    expect(r.byTestId("trail").props.maxFontSizeMultiplier).toBe(2);
    expect(r.view.getByText("Grade 3 · Age 8").props.maxFontSizeMultiplier).toBe(2);
    expect(r.view.getByText(/Noah Adams/).props.maxFontSizeMultiplier).toBe(2);
  });
});

describe("[FR-030] Row passes expectAccessible in every variant", () => {
  for (const v of VARIANTS) {
    for (const fontScale of [1, LARGEST_TEXT]) {
      it(`${v.label} x${fontScale}`, async () => {
        const r = await renderApp(
          <>
            <Row
              title="Fall 2027"
              subtitle="Tackle football · Oct 7, 2026 – Jan 5, 2027"
              status={{ tone: "positive", text: "Current" }}
              onPress={() => {}}
            />
            <Row title="Alice Rivera" trailing={<Text>Guardian</Text>} />
          </>,
          { scheme: v.scheme, viewport: v.viewport, fontScale },
        );
        await expectAccessible(r);
      });
    }
  }
});
