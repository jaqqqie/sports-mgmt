/** 037: what the sign-up flow tests share. The three steps are one route, so every test starts on step 1. */
import { expect } from "@jest/globals";
import SignUp from "@/app/(tabs)/kids/sign-up/index";
import { setDoubleTapGuard } from "@/features/registration/useDoubleTapGuard";
import { press } from "./_support";
import {
  CODE,
  leoChild,
  openLinkPage,
  REG,
  type RegistrationApi,
  registrationApi,
  regSeasonWorld,
  sofiaChild,
} from "./fake-api/registrations";
import { renderApp } from "./render";

// Tests press at once; the guard has its own test.
setDoubleTapGuard(0);

export type Flow = Awaited<ReturnType<typeof renderApp>>;

export const linkApi = (link: Record<string, unknown> = {}) =>
  registrationApi(regSeasonWorld(), {
    link: openLinkPage({ children: [leoChild(), sofiaChild()], ...link }),
  });

export const open = (api: RegistrationApi = linkApi(), extra = {}) =>
  renderApp(<SignUp />, { api, params: { c: CODE }, ...extra });

export const start = (r: Flow, childId: string = REG.leo) => press(r, `signup-register-${childId}`);

/** One of the three shown, or through "Other grade…". */
export async function pickGrade(r: Flow, grade: string): Promise<void> {
  if (r.queryByTestId(`register-grade-${grade}`)) return press(r, `register-grade-${grade}`);
  await press(r, "register-other-grade");
  await press(r, `register-sheet-grade-${grade}`);
}

/** From step 1 to the check (step 4) for a child whose grade preselects a division and whose details are complete. */
export async function toCheck(r: Flow, childId: string = REG.leo, grade = "3"): Promise<void> {
  await start(r, childId);
  await pickGrade(r, grade);
  await press(r, "register-continue");
  await press(r, "details-continue");
}

export const isSelected = (r: Flow, testID: string): boolean => {
  const state = r.byTestId(testID).props.accessibilityState;
  return state?.selected === true || state?.checked === true;
};
export const isDisabled = (r: Flow, testID: string): boolean =>
  r.byTestId(testID).props.accessibilityState?.disabled === true;

export function expectStep(r: Flow, step: 1 | 2 | 3 | 4): void {
  expect([
    r.queryByTestId("signup-season-heading") !== null,
    r.queryByTestId("signup-step-2") !== null,
    r.queryByTestId("signup-step-3") !== null,
    r.queryByTestId("signup-step-4") !== null,
  ]).toEqual([step === 1, step === 2, step === 3, step === 4]);
}

export type Sent = { id: string; childId: string; grade: string; divisionId: string | null };

/**
 * Every POST /v1/registrations body, the failed ones too. `fail("never_arrives")` loses the next request;
 * `fail("answer_lost")` lets the server save it and loses the answer.
 */
export function watchRegistrations(api: RegistrationApi) {
  const impl = api as unknown as {
    handle(input: unknown, init?: { method?: string; body?: unknown }): Promise<unknown>;
  };
  const inner = impl.handle.bind(impl);
  const sent: Sent[] = [];
  let next: "never_arrives" | "answer_lost" | null = null;
  impl.handle = async (input, init) => {
    if (init?.method !== "POST" || !String(input).endsWith("/v1/registrations"))
      return inner(input, init);
    sent.push(JSON.parse(init.body as string) as Sent);
    const mode = next;
    next = null;
    if (mode === "never_arrives") throw new TypeError("Network request failed");
    const res = await inner(input, init);
    if (mode === "answer_lost") throw new TypeError("Network request failed");
    return res;
  };
  return {
    sent,
    fail: (mode: "never_arrives" | "answer_lost") => {
      next = mode;
    },
  };
}
