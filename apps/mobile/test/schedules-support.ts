/**
 * 011 (specs/011-schedules T024-T032): shared helpers of the schedule screen tests. No app imports, so it compiles before the screens
 * exist. Ids are those of `e2e/flows/TESTIDS.md` "011 Schedules test ids".
 */
import { expect } from "@jest/globals";
import { act } from "@testing-library/react-native";
import type { TestInstance } from "test-renderer";
import type { RenderedApp } from "./_helpers";
import { press, tapSize, textOf } from "./_support";
import { ID } from "./fake-api/schedules";
import { ORG1, SID, TID } from "./seasons-support";

export { ID };

/** Route params of the admin team routes (`…/divisions/<d>/teams/<t>/…`). */
export const adminParams = (extra: Record<string, string> = {}) => ({
  orgId: ORG1,
  seasonId: SID.fall27,
  divisionId: ID.division,
  teamId: TID(1),
  ...extra,
});
export const ADMIN_TEAM = `/(tabs)/admin/${ORG1}/seasons/${SID.fall27}/divisions/${ID.division}/teams/${TID(1)}`;
export const ADMIN_SEASON = `/(tabs)/admin/${ORG1}/seasons/${SID.fall27}`;
export const COACH_TEAM = `/(tabs)/teams/${ID.navy}`;
export const KID = `/(tabs)/kids/${ID.child}`;
export const KID_TEAM = `${KID}/teams/${ID.navy}`;

/** The accessibility state of an element (`selected`, `checked`, `disabled`). */
export const stateOf = (n: TestInstance) =>
  (n.props.accessibilityState ?? {}) as { selected?: boolean; checked?: boolean | "mixed" };

export const labelOf = (n: TestInstance): string =>
  typeof n.props.accessibilityLabel === "string" ? n.props.accessibilityLabel : "";

/** Text a screen reader gets from an element: its label, else its text. */
export const spoken = (n: TestInstance): string => labelOf(n) || textOf(n);

/** The roles of the elements whose testID matches: every one must be a header. */
export function expectHeaders(r: RenderedApp, ...ids: (string | RegExp)[]): void {
  for (const id of ids) {
    const nodes = r.view.queryAllByTestId(id);
    expect(nodes.length).toBeGreaterThan(0);
    for (const n of nodes) expect(n.props.accessibilityRole).toBe("header");
  }
}

/**
 * Every element with this testID is at least 44 pt tall: itself, or the pressable host it sits in or holds (a row's testID can be on a wrapper
 * of the pressable). A control's width is only checked by `expectAccessible` (full-width controls have no width of their own).
 */
export function expectTapTargets(r: RenderedApp, ...ids: (string | RegExp)[]): void {
  const tall = (n: TestInstance): boolean => tapSize(n).height >= 44;
  const within = (n: TestInstance): boolean =>
    tall(n) || (n.children ?? []).some((c) => typeof c !== "string" && within(c as TestInstance));
  for (const id of ids) {
    const nodes = r.view.queryAllByTestId(id);
    expect(nodes.length).toBeGreaterThan(0);
    for (const n of nodes) {
      const near = within(n) || (n.parent ? tall(n.parent) : false);
      expect(near).toBe(true);
    }
  }
}

/** Pick a time through the mocked picker (`TimeField`): the picker takes a UTC `Date` whose UTC hours and minutes are the time. */
export async function pickTime(r: RenderedApp, fieldTestID: string, hhmm: string): Promise<void> {
  await press(r, fieldTestID);
  const [h, m] = hhmm.split(":").map(Number) as [number, number];
  const d = new Date(Date.UTC(2000, 0, 1, h, m));
  const picker = r.byTestId(`${fieldTestID}-picker`);
  await act(async () => {
    (picker.props.onChange as (e: unknown, d: Date) => void)(
      { type: "set", nativeEvent: { timestamp: d.getTime(), utcOffset: 0 } },
      d,
    );
  });
  await press(r, `${fieldTestID}-done`);
}

/** Pick a calendar day through the mocked picker (as `seasons-support.pickDate`). */
export async function pickDay(r: RenderedApp, fieldTestID: string, iso: string): Promise<void> {
  await press(r, fieldTestID);
  const d = new Date(`${iso}T00:00:00.000Z`);
  const picker = r.byTestId(`${fieldTestID}-picker`);
  await act(async () => {
    (picker.props.onChange as (e: unknown, d: Date) => void)(
      { type: "set", nativeEvent: { timestamp: d.getTime(), utcOffset: 0 } },
      d,
    );
  });
  await press(r, `${fieldTestID}-done`);
}

/** Texts of every element whose testID matches, in order. */
export const textsOf = (r: RenderedApp, id: string | RegExp): string[] =>
  r.view.queryAllByTestId(id).map((n) => textOf(n));

/** Holds every answer of the fake until `release()` (a tap while the first write is in flight). */
export function holdAnswers(api: object): () => void {
  let release: () => void = () => {};
  const gate = new Promise<void>((res) => {
    release = res;
  });
  const impl = api as { handle: (...a: unknown[]) => Promise<unknown> };
  const handle = impl.handle.bind(impl);
  impl.handle = async (...a: unknown[]) => {
    await gate;
    return handle(...a);
  };
  return release;
}

type Walkable = { props?: Record<string, unknown>; children?: unknown[] };
/** The testIDs under a node, in document order (the node's own first). */
export function testIdsIn(node: unknown): string[] {
  const out: string[] = [];
  const walk = (n: unknown): void => {
    if (!n || typeof n !== "object") return;
    const w = n as Walkable;
    if (typeof w.props?.testID === "string") out.push(w.props.testID);
    for (const c of w.children ?? []) walk(c);
  };
  walk(node);
  return out;
}
/** How many header elements sit under a node. */
export function headersIn(node: unknown): number {
  let count = 0;
  const walk = (n: unknown): void => {
    if (!n || typeof n !== "object") return;
    const w = n as Walkable;
    if (w.props?.accessibilityRole === "header") count += 1;
    for (const c of w.children ?? []) walk(c);
  };
  walk(node);
  return count;
}
