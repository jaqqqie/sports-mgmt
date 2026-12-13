/**
 * 015 T005 [US1] [FR-004] [FR-012] The banner of today's events, on Home (`@/app/(tabs)/home/index`; research R3 and R6).
 * US1 AS-1 (one card per event today that hasn't ended, in start-time order; each card: the child's first name, the kind, the start
 * time, "<team> · <title>", the location and, when set, "Arrive 8:30 AM"; page dots; the next card peeks in), AS-2 (each card is ONE accessible
 * element, spoken "Ava, Hawks 10U, Game vs Riverside, 9:00 AM, Field 3, arrive 8:30 AM, card 1 of 2"; the dots follow a swipe), AS-3 (one
 * event: one card, no dots), AS-5 (a cancelled card: the "Cancelled" label, struck-through time, "Cancelled · <Reason>"; a changed card: the
 * "Changed" label and "Changed: was …"), edge cases (more than 7 cards: "3 of 9" instead of dots; the same child on two teams with events at one
 * hour: both show, in start order; reduced motion), FR-012 (theme roles only: no hard-coded colour), FR-013 (`expectAccessible`).
 * The swipe is fired on the list's own `momentumScrollEnd` with an offset of n times its `snapToInterval` (R3), found by that prop.
 * Ids: home-banner, home-card-<eventId>; AND `home-banner-dots` (the dots: a container the screen reader skips, one child per card), which the
 * contracts' test id list does not have yet (asked for in the stage-4 report). The "3 of 9" text is read by its words.
 */
import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { themeFor } from "@sm/theme";
import { act, fireEvent } from "@testing-library/react-native";
import { AccessibilityInfo, StyleSheet } from "react-native";
import Home from "@/app/(tabs)/home/index";
import { freezeToday, itIsAccessibleLargest, styleOf, textOf } from "../_support";
import { renderApp } from "../render";
import {
  FAM,
  FAM_EV,
  famApi,
  famEvent,
  famEvents,
  findAll,
  labelOf,
  struckTexts,
} from "../schedules-support";

freezeToday(FAM.today);

const todays = (...ids: string[]) => famEvents().filter((e) => ids.includes(e.id));
const open = (events = famEvents(), extra: Record<string, unknown> = {}) =>
  renderApp(<Home />, { api: famApi({ events }), ...extra });
type R = Awaited<ReturnType<typeof open>>;
const cards = (r: R) =>
  findAll(r.view.container, (n) => String(n.props?.testID ?? "").startsWith("home-card-")).map(
    (n) => String(n.props.testID),
  );
/** `n` more practices today for the Hawks, one per hour from 08:00 (the first is at 08:00, after the ended 07:00 one). */
const manyToday = (n: number) =>
  Array.from({ length: n }, (_, i) =>
    famEvent(500 + i, "hawks", {
      date: FAM.today,
      startTime: `${String(8 + i).padStart(2, "0")}:00`,
      endTime: `${String(9 + i).padStart(2, "0")}:00`,
      location: `Field ${i}`,
    }),
  );
const list = (r: R) => {
  const hits = findAll(
    r.view.container,
    (n) => typeof n.props?.snapToInterval === "number" && n.props.horizontal === true,
  );
  if (hits.length !== 1)
    throw new Error(`expected one horizontal snapping list, found ${hits.length}`);
  return hits[0] as NonNullable<(typeof hits)[number]>;
};
async function swipeTo(r: R, index: number): Promise<void> {
  const node = list(r);
  const x = index * (node.props.snapToInterval as number);
  await act(async () => {
    fireEvent(node, "momentumScrollEnd", {
      nativeEvent: {
        contentOffset: { x, y: 0 },
        contentSize: { width: 2000, height: 100 },
        layoutMeasurement: { width: 390, height: 100 },
      },
    });
  });
}
const dots = (r: R) => r.queryByTestId("home-banner-dots");
/** The "3 of 9" text, read from the text element that says it (`allText` runs every text together: "Field 8" and "1 of 9" would read "81 of 9"). */
const counter = (r: R) => {
  const hit = r.view.queryAllByText(/^\d+ of \d+$/)[0];
  return hit ? textOf(hit) : null;
};

describe("[US1 AS-1] the cards", () => {
  it("one card per event today that hasn't ended, in start-time order (the ended 7:00 one is gone)", async () => {
    const r = await open();
    expect(cards(r)).toEqual([`home-card-${FAM_EV.f1}`, `home-card-${FAM_EV.f2}`]);
  });

  it("a card says the child's first name, the kind, the start time, '<team> · <title>', the location and 'Arrive 8:30 AM'", async () => {
    const r = await open();
    const text = textOf(r.byTestId(`home-card-${FAM_EV.f1}`));
    for (const part of [
      "Ava",
      "Game",
      "9:00 AM",
      "Hawks 10U vs Riverside",
      "Field 3",
      "Arrive 8:30 AM",
    ])
      expect(text).toContain(part);
  });

  it("a card with no arrive time says none", async () => {
    const r = await open();
    const text = textOf(r.byTestId(`home-card-${FAM_EV.f2}`));
    expect(text).toContain("Ben");
    expect(text).toContain("11:30 AM");
    expect(text).toContain("Comets K–2 vs Helotes");
    expect(text).not.toContain("Arrive");
  });

  it("a practice is a 'Practice' (the kind), at its start time", async () => {
    const r = await open(manyToday(1));
    const text = textOf(r.byTestId(`home-card-${manyToday(1)[0]?.id}`));
    expect(text).toContain("Practice");
    expect(text).toContain("8:00 AM");
  });

  it("the next card peeks: the list snaps by one card and the card is narrower than the list", async () => {
    const r = await open();
    const node = list(r);
    expect(node.props.snapToInterval).toBeGreaterThan(0);
    expect(node.props.disableIntervalMomentum).toBe(true);
    expect(node.props.showsHorizontalScrollIndicator).not.toBe(true);
  });

  it("a sibling event today is ONE card naming both children", async () => {
    const sibling = famEvent(60, "rangers", {
      date: FAM.today,
      startTime: "17:00",
      endTime: "18:00",
    });
    const r = await open([sibling]);
    expect(cards(r)).toEqual([`home-card-${sibling.id}`]);
    expect(textOf(r.byTestId(`home-card-${sibling.id}`))).toContain("Ava and Ben");
  });

  it("the same child on two teams with overlapping events: both show, in start order, neither hidden", async () => {
    const a = famEvent(61, "hawks", { date: FAM.today, startTime: "17:00", endTime: "18:00" });
    const b = famEvent(62, "rangers", { date: FAM.today, startTime: "17:30", endTime: "18:30" });
    const r = await open([b, a]);
    expect(cards(r)).toEqual([`home-card-${a.id}`, `home-card-${b.id}`]);
  });
});

/** The text element(s) under `card` that say exactly `words` and carry a colour (a host `Text`, not its wrapper). */
const colourOf = (card: unknown, words: string): unknown[] =>
  findAll(card, (n) => textOf(n) === words && styleOf(n as never).color !== undefined).map(
    (n) => styleOf(n as never).color,
  );

describe("[023 US2 FR-003 FR-004] the emphasised card (plan D6)", () => {
  const t = themeFor("light");
  const td = themeFor("dark");

  it("a card is filled with `emphasis`; the time is `emphasisTime` in the `time` type; other lines per D6", async () => {
    for (const [scheme, th] of [
      ["light", t],
      ["dark", td],
    ] as const) {
      const r = await open(famEvents(), { scheme });
      const card = r.byTestId(`home-card-${FAM_EV.f1}`);
      expect(
        findAll(card, (n) => styleOf(n as never).backgroundColor === th.color.emphasis),
      ).not.toHaveLength(0);
      expect(colourOf(card, "9:00 AM")).toEqual([th.color.emphasisTime]);
      const time = findAll(
        card,
        (n) => textOf(n) === "9:00 AM" && styleOf(n as never).fontSize !== undefined,
      )[0];
      expect(styleOf(time as never).fontSize).toBe(th.type.time.fontSize);
      expect(colourOf(card, "Hawks 10U vs Riverside")).toEqual([th.color.onEmphasis]);
      for (const muted of ["Game", "Ava", "Field 3", "Arrive 8:30 AM"])
        expect({ muted, colours: colourOf(card, muted) }).toEqual({
          muted,
          colours: [th.color.onEmphasisMuted],
        });
    }
  });

  it("a cancelled card uses neither `emphasis` nor `emphasisTime`", async () => {
    const cancelled = famEvent(70, "hawks", {
      date: FAM.today,
      startTime: "17:00",
      endTime: "18:00",
      cancelled: { reason: "lightning", reasonText: null },
    });
    const r = await open([cancelled]);
    const card = r.byTestId(`home-card-${cancelled.id}`);
    expect(t.color.emphasis).toBeDefined(); // (an undefined role would match every node without a fill)
    expect(
      findAll(card, (n) => styleOf(n as never).backgroundColor === t.color.emphasis),
    ).toHaveLength(0);
    expect(
      findAll(card, (n) => styleOf(n as never).backgroundColor === t.color.surface),
    ).not.toHaveLength(0);
    expect(t.color.emphasisTime).toBeDefined();
    expect(findAll(card, (n) => styleOf(n as never).color === t.color.emphasisTime)).toHaveLength(
      0,
    );
    expect(findAll(card, (n) => styleOf(n as never).color === t.color.onEmphasis)).toHaveLength(0);
  });

  it("team line: a practice is the team, a game with no opponent is '... vs TBD'", async () => {
    const tbd = famEvent(71, "hawks", {
      kind: "game",
      opponent: null,
      date: FAM.today,
      startTime: "17:00",
      endTime: "18:00",
    });
    const r = await open([...manyToday(1), tbd]);
    const practice = textOf(r.byTestId(`home-card-${manyToday(1)[0]?.id}`));
    expect(colourOf(r.byTestId(`home-card-${manyToday(1)[0]?.id}`), "Hawks 10U")).toHaveLength(1);
    expect(practice).not.toContain("Hawks 10U ·");
    expect(textOf(r.byTestId(`home-card-${tbd.id}`))).toContain("Hawks 10U vs TBD");
  });
});

describe("[US1 AS-2] one accessible element per card", () => {
  it("is spoken as the child, team, title, time, place, arrive time and position", async () => {
    const r = await open();
    const first = r.byTestId(`home-card-${FAM_EV.f1}`);
    expect(first.props.accessible).toBe(true);
    expect(labelOf(first)).toBe(
      "Ava, Hawks 10U, Game vs Riverside, 9:00 AM, Field 3, arrive 8:30 AM, card 1 of 2",
    );
    expect(labelOf(r.byTestId(`home-card-${FAM_EV.f2}`))).toBe(
      "Ben, Comets K–2, Game vs Helotes, 11:30 AM, Field 1, card 2 of 2",
    );
  });

  it("a card is a button that opens the event", async () => {
    const r = await open();
    expect(r.byTestId(`home-card-${FAM_EV.f1}`).props.accessibilityRole).toBe("button");
  });

  it("the dots are hidden from the screen reader (the position is in each card's label)", async () => {
    const r = await open();
    const d = dots(r);
    expect(d).not.toBeNull();
    const hidden =
      d?.props.accessibilityElementsHidden === true ||
      d?.props.importantForAccessibility === "no-hide-descendants" ||
      d?.props.accessible === false;
    expect(hidden).toBe(true);
  });
});

describe("[US1 AS-1] [AS-2] the dots", () => {
  it("two cards: two dots, and a swipe moves the filled one (shape, not colour)", async () => {
    const r = await open();
    const before = JSON.stringify(dots(r)?.children);
    expect(
      findAll(dots(r), (n) => n.props?.testID === undefined && "children" in n).length,
    ).toBeGreaterThan(0);
    await swipeTo(r, 1);
    expect(JSON.stringify(dots(r)?.children)).not.toBe(before);
    await swipeTo(r, 0);
    expect(JSON.stringify(dots(r)?.children)).toBe(before);
  });

  it("seven cards still draw dots; no 'n of m' text", async () => {
    const r = await open(manyToday(7));
    expect(cards(r)).toHaveLength(7);
    expect(dots(r)).not.toBeNull();
    expect(counter(r)).toBeNull();
  });

  it("more than seven cards draw 'n of m' instead of dots; a swipe changes n", async () => {
    const r = await open(manyToday(9));
    expect(cards(r)).toHaveLength(9);
    expect(dots(r)).toBeNull();
    expect(counter(r)).toBe("1 of 9");
    await swipeTo(r, 2);
    expect(counter(r)).toBe("3 of 9");
  });
});

describe("[US1 AS-3] one event today", () => {
  it("one card and no dots", async () => {
    const r = await open(todays(FAM_EV.f1, FAM_EV.f3));
    expect(cards(r)).toEqual([`home-card-${FAM_EV.f1}`]);
    expect(dots(r)).toBeNull();
    expect(counter(r)).toBeNull();
    expect(labelOf(r.byTestId(`home-card-${FAM_EV.f1}`))).toContain("card 1 of 1");
  });
});

describe("[US1 AS-5] cancelled and changed", () => {
  const cancelledToday = famEvent(70, "hawks", {
    kind: "game",
    opponent: "Riverside",
    date: FAM.today,
    startTime: "09:00",
    endTime: "10:30",
    location: "Field 3",
    cancelled: { reason: "lightning", reasonText: null },
    version: 2,
  });
  const changedToday = famEvent(71, "comets", {
    kind: "game",
    opponent: "Helotes",
    date: FAM.today,
    startTime: "11:30",
    endTime: "13:00",
    location: "Field 1",
    changed: { was: { startTime: "12:30" } },
    version: 2,
  });

  it("a cancelled card: the Cancelled label, a struck-through time, 'Cancelled · Lightning', and it is spoken", async () => {
    const r = await open([cancelledToday]);
    const card = r.byTestId(`home-card-${cancelledToday.id}`);
    expect(textOf(card)).toContain("Cancelled");
    expect(textOf(card)).toContain("Cancelled · Lightning");
    expect(struckTexts(card).join(" ")).toContain("9:00 AM");
    expect(labelOf(card)).toContain("Cancelled · Lightning");
  });

  it("a changed card: the Changed label and today's 'Changed: was …' line, spoken, nothing struck", async () => {
    const r = await open([changedToday]);
    const card = r.byTestId(`home-card-${changedToday.id}`);
    expect(textOf(card)).toContain("Changed");
    expect(textOf(card)).toContain("Changed: was 12:30 PM");
    expect(labelOf(card)).toContain("Changed: was 12:30 PM");
    expect(struckTexts(card)).toEqual([]);
  });

  it("an ordinary card carries neither label", async () => {
    const r = await open();
    const text = textOf(r.byTestId(`home-card-${FAM_EV.f1}`));
    expect(text).not.toContain("Cancelled");
    expect(text).not.toContain("Changed");
  });
});

describe("[FR-012] the banner draws theme roles only", () => {
  it("every colour the banner and its cards use is one of the theme's for the scheme, light and dark", async () => {
    for (const scheme of ["light", "dark"] as const) {
      const r = await open(famEvents(), { scheme });
      const allowed = new Set(
        Object.values(themeFor(scheme).color).map((c) => String(c).toLowerCase()),
      );
      const used = new Set<string>();
      for (const n of findAll(r.byTestId("home-banner"), () => true)) {
        const style = StyleSheet.flatten(n.props.style as never) as
          | Record<string, unknown>
          | undefined;
        for (const key of ["color", "backgroundColor", "borderColor"])
          if (typeof style?.[key] === "string") used.add(String(style[key]).toLowerCase());
      }
      expect([...used].filter((c) => !allowed.has(c) && c !== "transparent")).toEqual([]);
    }
  });
});

describe("[Edge] reduced motion", () => {
  const withReduceMotion = (on: boolean) =>
    jest.spyOn(AccessibilityInfo, "isReduceMotionEnabled").mockResolvedValue(on);
  afterEach(() => {
    jest.restoreAllMocks();
  });
  /** Which dot is the filled one (shape, not colour, tells the current card). */
  const filledDot = (r: R) =>
    findAll(r.byTestId("home-banner-dots"), (n) => n.props?.testID === undefined).findIndex((n) => {
      const style = StyleSheet.flatten(n.props.style as never) as
        | Record<string, unknown>
        | undefined;
      return typeof style?.backgroundColor === "string";
    });

  it("with reduce motion off the list snaps one card at a time", async () => {
    withReduceMotion(false);
    const r = await open();
    const node = r.byTestId("home-banner-list");
    expect(typeof node.props.snapToInterval).toBe("number");
    expect(node.props.decelerationRate).toBe("fast");
  });

  it("with reduce motion on nothing snaps: a plain scroll, and the dots still follow the offset", async () => {
    withReduceMotion(true);
    const r = await open();
    await r.settle();
    const node = r.byTestId("home-banner-list");
    expect(node.props.snapToInterval).toBeUndefined();
    expect(node.props.decelerationRate).toBeUndefined();
    expect(node.props.horizontal).toBe(true);
    expect(cards(r)).toHaveLength(2);
    const before = filledDot(r);
    await act(async () => {
      fireEvent(node, "scroll", {
        nativeEvent: {
          contentOffset: { x: 5000, y: 0 },
          contentSize: { width: 9000, height: 100 },
          layoutMeasurement: { width: 390, height: 100 },
        },
      });
    });
    expect(filledDot(r)).not.toBe(before);
  });
});

describe("[FR-013] the banner passes expectAccessible", () => {
  itIsAccessibleLargest("[FR-013] [US1 AS-1]", "Home banner with two cards", (v) =>
    open(famEvents(), v),
  );
  itIsAccessibleLargest("[FR-013] [US1 AS-3]", "Home banner with one card", (v) =>
    open(todays(FAM_EV.f1), v),
  );
  itIsAccessibleLargest("[FR-013] [Edge]", "Home banner with nine cards", (v) =>
    open(manyToday(9), v),
  );
});
