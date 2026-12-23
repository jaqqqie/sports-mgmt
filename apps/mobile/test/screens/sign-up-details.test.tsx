/** 047: step 3 of a season sign-up, the child's details and this season's answers. */
import { describe, expect, it } from "@jest/globals";
import { act, userEvent } from "@testing-library/react-native";
import { itIsAccessibleLargest, press } from "../_support";
import {
  ADDRESS,
  CONTACT,
  childDetails,
  completeDetails,
  DIVS,
  HEALTH,
  holdPuts,
  leoChild,
  REG,
  sofiaChild,
  storedItem,
} from "../fake-api/registrations";
import {
  expectStep,
  isSelected,
  linkApi,
  open,
  pickGrade,
  start,
  watchRegistrations,
} from "../sign-up-support";

const QUESTIONS = {
  version: 3,
  items: ["address", "contact_1", "health", "school", "jersey"],
};
const api = (details = completeDetails()) => {
  const a = linkApi({ questions: QUESTIONS });
  a.reg.details[REG.leo] = details;
  return a;
};
const toDetails = async (a: ReturnType<typeof api>) => {
  const r = await open(a);
  await start(r);
  await pickGrade(r, "3");
  await press(r, "register-continue");
  expectStep(r, 3);
  return r;
};
const type = (r: Awaited<ReturnType<typeof toDetails>>, id: string, text: string) =>
  userEvent.type(r.byTestId(id), text);
const puts = (a: ReturnType<typeof api>) => a.reg.requests.filter((q) => q.path.startsWith("PUT"));

describe("[047 A2] step 3", () => {
  it("preselects last time's grade moved up a year", async () => {
    const r = await open(
      api(childDetails({ last: { grade: "2", ageAsOf: "2026-09-01", answers: null } })),
    );
    await start(r);
    expect(isSelected(r, "register-grade-3")).toBe(true);
    expect(isSelected(r, `register-division-${DIVS[1].id}`)).toBe(true);
  });

  it("shows what is stored without asking again, and saves nothing unchanged", async () => {
    const a = api();
    const { sent } = watchRegistrations(a);
    const r = await toDetails(a);
    expect(r.queryByTestId("details-address-summary")).not.toBeNull();
    expect(r.queryByTestId("details-address-line1")).toBeNull();
    await press(r, "details-continue");
    expectStep(r, 4);
    expect(puts(a)).toEqual([]);
    await press(r, "register-submit");
    expect(sent[0]).toMatchObject({
      details: {
        questionsVersion: 3,
        seen: { address: 1, contact_1: 1, health: 1, school: null },
        addressWithheld: false,
        answers: { jersey: null },
      },
    });
  });

  it("[A3] stops at what is required, and lets the rest be skipped", async () => {
    const a = api(childDetails({ items: { contact_1: storedItem(CONTACT) } }));
    const r = await toDetails(a);
    await press(r, "details-continue");
    expectStep(r, 3);
    expect(r.queryByTestId("details-address-error")).not.toBeNull();
    expect(r.queryByTestId("details-health-error")).not.toBeNull();
    expect(r.queryByTestId("details-school-error")).toBeNull();
  });

  it("saves the changed items first, then sends the new versions", async () => {
    const a = api(
      childDetails({ items: { address: storedItem(ADDRESS), contact_1: storedItem(CONTACT) } }),
    );
    const { sent } = watchRegistrations(a);
    const r = await toDetails(a);
    await press(r, "details-health-nothing");
    await press(r, "details-jersey-ym");
    await press(r, "details-continue");
    expect(puts(a).map((q) => q.body)).toEqual([
      { items: { health: { version: null, value: HEALTH } } },
    ]);
    await press(r, "register-submit");
    expect(sent[0]).toMatchObject({
      details: { seen: { health: 10 }, answers: { jersey: "ym" } },
    });
  });

  it("[A8] a court order leaves the address out", async () => {
    const a = api(
      childDetails({
        items: { contact_1: storedItem(CONTACT), health: storedItem(HEALTH) },
        seenBy: ["Sam Ortega"],
      }),
    );
    const { sent } = watchRegistrations(a);
    const r = await toDetails(a);
    expect(r.queryByTestId("details-address-seen-by")).not.toBeNull();
    await press(r, "details-withhold");
    expect(r.queryByTestId("details-address-line1")).toBeNull();
    await press(r, "details-continue");
    await press(r, "register-submit");
    expect(sent[0]).toMatchObject({ details: { addressWithheld: true, seen: { address: null } } });
  });

  it("[A7] does not ask a guardian an address is hidden from", async () => {
    const a = api(
      childDetails({
        hidden: { orgNames: ["Chargers"], school: true },
        items: { contact_1: storedItem(CONTACT), health: storedItem(HEALTH) },
      }),
    );
    const r = await toDetails(a);
    expect(r.queryByTestId("details-address-hidden")).not.toBeNull();
    expect(r.queryByTestId("details-school-hidden")).not.toBeNull();
    expect(r.queryByTestId("details-address-line1")).toBeNull();
    expect(r.queryByTestId("details-withhold")).toBeNull();
    await press(r, "details-continue");
    expectStep(r, 4);
  });

  it("'Same as' fills in a brother or sister's answers, never over this child's own", async () => {
    const a = api(childDetails({ items: { health: storedItem(HEALTH) } }));
    a.reg.details[REG.sofia] = completeDetails();
    const r = await toDetails(a);
    await press(r, `details-same-as-${REG.sofia}`);
    expect(r.byTestId("details-address-line1").props.value).toBe(ADDRESS.line1);
    expect(r.queryByTestId("details-health-summary")).not.toBeNull();
    await press(r, "details-continue");
    expectStep(r, 4);
    const sent = puts(a)[0]?.body as { items: object } | undefined;
    expect(Object.keys(sent?.items ?? {}).sort()).toEqual(["address", "contact_1"]);
  });

  it("'Same as' never copies a brother or sister's health note", async () => {
    const a = api(childDetails());
    a.reg.details[REG.sofia] = completeDetails();
    const r = await toDetails(a);
    await press(r, `details-same-as-${REG.sofia}`);
    expect(r.byTestId("details-address-line1").props.value).toBe(ADDRESS.line1);
    await press(r, "details-continue");
    expectStep(r, 3);
    expect(puts(a)).toHaveLength(0);
  });

  it("what is typed while it saves is kept, and holds the parent on this step", async () => {
    const a = api();
    const r = await toDetails(a);
    await press(r, "details-address-change");
    await type(r, "details-address-line2", "Apt 2");
    const release = holdPuts(a);
    await press(r, "details-continue");
    await press(r, "details-contact_1-change");
    await type(r, "details-contact_1-name", " Jr");
    await act(async () => release());
    expectStep(r, 3);
    expect(r.byTestId("details-contact_1-name").props.value).toBe(`${CONTACT.name} Jr`);
    await press(r, "details-continue");
    expectStep(r, 4);
    expect(puts(a)).toHaveLength(2);
  });

  it("someone else's change while saving keeps what was typed and says so", async () => {
    const a = api();
    const r = await toDetails(a);
    await press(r, "details-address-change");
    await userEvent.clear(r.byTestId("details-address-line1"));
    await type(r, "details-address-line1", "9 Oak St");
    const theirs = storedItem({ ...ADDRESS, line1: "1 Elm St" }, 4);
    a.reg.details[REG.leo] = childDetails({
      items: { ...a.reg.details[REG.leo]?.items, address: theirs },
    });
    await press(r, "details-continue");
    expectStep(r, 3);
    expect(r.queryByTestId("details-notice")).not.toBeNull();
    expect(r.queryByTestId("details-address-saved-now")).not.toBeNull();
    expect(r.byTestId("details-address-line1").props.value).toBe("9 Oak St");
    await press(r, "details-continue");
    expectStep(r, 4);
  });

  it.each([
    [409, "edit_conflict", { questions: "changed" }],
    [409, "edit_conflict", { details: "changed" }],
    [422, "validation_failed", { jersey: "invalid" }],
  ])("a refused sign-up (%i %s %j) returns to step 3", async (status, code, fields) => {
    const a = api();
    const r = await toDetails(a);
    await press(r, "details-jersey-ym");
    await press(r, "details-continue");
    a.fail("POST", "/v1/registrations", { status, code, fields } as never);
    await press(r, "register-submit");
    expectStep(r, 3);
    expect(r.queryByTestId("details-notice")).not.toBeNull();
    expect(isSelected(r, "details-jersey-ym")).toBe(true);
  });

  it("typed details are guarded on the way out", async () => {
    const r = await toDetails(api(childDetails()));
    await type(r, "details-address-line1", "9");
    await press(r, "signup-close");
    expect(r.queryByTestId("discard-dialog")).not.toBeNull();
  });
});

itIsAccessibleLargest("[047]", "step 3 with stored and missing answers", async (v) => {
  const a = linkApi({
    questions: {
      version: 1,
      items: ["address", "contact_1", "health", "second_guardian", "jersey", "siblings"],
    },
    children: [leoChild(), sofiaChild()],
  });
  a.reg.details[REG.leo] = childDetails({ items: { contact_1: storedItem(CONTACT) } });
  const r = await open(a, v);
  await start(r);
  await pickGrade(r, "3");
  await press(r, "register-continue");
  return r;
});
