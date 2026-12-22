/** Small helpers shared by the stage-4 mobile tests (mine; the shared harness is T032's). */
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { userEvent } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import type { TestInstance } from "test-renderer";
import type { FakeApi, FakeWorld, RenderAppOptions, RenderedApp, Variant } from "./_helpers";
import { expectAccessible } from "./a11y";
import { createFakeApi } from "./fake-api";
import { VARIANTS } from "./render";

/**
 * Freeze only `Date` at noon UTC of `isoDate` for every test in the calling scope; timers stay real
 * so async UI keeps working. Re-frozen before each test because `afterEach` restores real timers.
 */
export function freezeToday(isoDate: string): void {
  beforeEach(() => freeze(isoDate));
  afterEach(() => {
    jest.useRealTimers();
  });
}

function freeze(isoDate: string): void {
  jest.useFakeTimers({
    now: new Date(`${isoDate}T12:00:00.000Z`),
    doNotFake: [
      "hrtime",
      "nextTick",
      "performance",
      "queueMicrotask",
      "requestAnimationFrame",
      "cancelAnimationFrame",
      "requestIdleCallback",
      "cancelIdleCallback",
      "setImmediate",
      "clearImmediate",
      "setInterval",
      "clearInterval",
      "setTimeout",
      "clearTimeout",
    ],
  });
}

/**
 * Registers one test per (scheme x viewport) that renders the screen and runs expectAccessible.
 * `tag` is the requirement id(s), e.g. "[FR-030] [FR-032]".
 */
export function itIsAccessible(
  tag: string,
  name: string,
  render: (
    variant: Pick<RenderAppOptions, "scheme" | "viewport" | "fontScale">,
  ) => Promise<RenderedApp>,
  options: { fontScale?: number } = {},
): void {
  describe(`${tag} ${name} passes expectAccessible`, () => {
    for (const v of VARIANTS as readonly Variant[]) {
      it(v.label, async () => {
        const rendered = await render({ scheme: v.scheme, viewport: v.viewport });
        await expectAccessible(rendered);
      });
    }
  });
  const { fontScale } = options;
  if (fontScale !== undefined) {
    describe(`${tag} ${name} passes expectAccessible at the largest text size (x${fontScale})`, () => {
      for (const v of VARIANTS as readonly Variant[]) {
        it(v.label, async () => {
          const rendered = await render({ scheme: v.scheme, viewport: v.viewport, fontScale });
          await expectAccessible(rendered);
        });
      }
    });
  }
}

/** The largest text size the project's tests use (`ui/choice.test.tsx`, Dynamic Type). */
export const LARGEST_TEXT = 2;

/** `itIsAccessible` at normal size and at the largest text size (the new season screens, SC-005). */
export function itIsAccessibleLargest(
  tag: string,
  name: string,
  render: Parameters<typeof itIsAccessible>[2],
): void {
  itIsAccessible(tag, name, render, { fontScale: LARGEST_TEXT });
}

/** Text content of a test instance, flattened. */
export function textOf(node: { children?: unknown }): string {
  const out: string[] = [];
  const walk = (n: unknown): void => {
    if (typeof n === "string") out.push(n);
    else if (n && typeof n === "object" && "children" in n && Array.isArray(n.children)) {
      for (const c of n.children) walk(c);
    }
  };
  walk(node);
  return out.join("");
}

/** All visible text of the rendered screen, for "contains no X" assertions. */
export function allText(r: RenderedApp): string {
  return textOf(r.view.container);
}

export { expect };

type Insets = number | { top?: number; bottom?: number; left?: number; right?: number } | undefined;
const inset = (h: Insets, a: "top" | "left", b: "bottom" | "right"): number =>
  typeof h === "number" ? h * 2 : (h?.[a] ?? 0) + (h?.[b] ?? 0);

/**
 * Effective touch size in points: min size (or fixed size) from the flattened style plus hitSlop
 * (theme-tokens.md: "Every pressable primitive sets minHeight and minWidth from size.minTapTarget,
 * or hitSlop that reaches it").
 */
export function tapSize(el: TestInstance): { width: number; height: number } {
  const s = StyleSheet.flatten(el.props.style) ?? {};
  const w = Number(s.minWidth ?? s.width ?? 0);
  const h = Number(s.minHeight ?? s.height ?? 0);
  return {
    width: w + inset(el.props.hitSlop as Insets, "left", "right"),
    height: h + inset(el.props.hitSlop as Insets, "top", "bottom"),
  };
}

/** Flattened style of a host element. */
export function styleOf(el: TestInstance): Record<string, unknown> {
  return (StyleSheet.flatten(el.props.style) ?? {}) as Record<string, unknown>;
}

/* ---- interaction shortcuts (RNTL 14: everything async) ---- */

/** Type `text` into the field with this testID (clears nothing; fields start empty). */
export async function fill(r: RenderedApp, testID: string, text: string): Promise<void> {
  await userEvent.type(r.byTestId(testID), text);
}

export async function fillAll(r: RenderedApp, values: Record<string, string>): Promise<void> {
  for (const [id, text] of Object.entries(values)) await fill(r, id, text);
}

/** Press the element with this testID and let the screen settle. */
export async function press(r: RenderedApp, testID: string): Promise<void> {
  await userEvent.press(r.byTestId(testID));
  await r.settle();
}

/** A fake API with the given world, signed in unless `signedIn: false`. */
export function newApi(world: Partial<FakeWorld> = {}, opts: { signedIn?: boolean } = {}): FakeApi {
  const api = createFakeApi();
  api.seed(world);
  if (opts.signedIn === false) api.auth.signedIn = false;
  return api;
}

/** JSON body of the first call to `method path`, or undefined. */
export function bodyOf(
  api: FakeApi,
  method: Parameters<FakeApi["callsTo"]>[0],
  path: string | RegExp,
): unknown {
  return api.callsTo(method, path)[0]?.body;
}

/** The secure-store keys of the per-adult settings (FR-003); Alice is the signed-in adult unless told otherwise. */
const ALICE_ADULT_ID = "00000000-0000-4000-8000-0000000000a1";
export const biometricKey = (adultId = ALICE_ADULT_ID) => `biometricEnabled.${adultId}`;
export const onboardedKey = (adultId = ALICE_ADULT_ID) => `onboarded.${adultId}`;

/** Waits until nothing is being read, twice in a row: admin mode's reads start each other, so one `settle` can return between two. */
export async function settleReads(r: RenderedApp): Promise<void> {
  for (let quiet = 0, tries = 0; quiet < 2 && tries < 40; tries++) {
    await r.settle();
    quiet = r.queryClient.isFetching() === 0 ? quiet + 1 : 0;
  }
}
