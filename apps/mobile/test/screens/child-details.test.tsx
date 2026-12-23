/** 047 A4, A7: a child's Details page. */
import { describe, expect, it } from "@jest/globals";
import { act, userEvent } from "@testing-library/react-native";
import ChildDetails from "@/app/(tabs)/kids/[childId]/details";
import { itIsAccessibleLargest, press } from "../_support";
import {
  ADDRESS,
  childDetails,
  completeDetails,
  holdPuts,
  registrationApi,
  storedItem,
} from "../fake-api/registrations";
import { aliceMe, c1AsAlice, ID } from "../fixtures";
import { renderApp } from "../render";

const api = (details = completeDetails()) =>
  registrationApi({ me: aliceMe, children: [c1AsAlice()] }, { details: { [ID.c1]: details } });
const open = (a = api(), extra = {}) =>
  renderApp(<ChildDetails />, { api: a, params: { childId: ID.c1 }, ...extra });
const puts = (a: ReturnType<typeof api>) =>
  a.reg.requests.filter((q) => q.path.startsWith("PUT")).map((q) => q.body);

describe("[047 A4] a child's details", () => {
  it("saves a removal and leaves", async () => {
    const a = api();
    const r = await open(a);
    await press(r, "details-health-clear");
    await press(r, "details-save");
    expect(puts(a)).toEqual([{ items: { health: { version: 1, value: null } } }]);
    expect(r.router.wentBack()).toBe(true);
  });

  it("asks before dropping a change, and not when nothing differs", async () => {
    let r = await open();
    await press(r, "details-address-change");
    await r.nav.requestBack();
    expect(r.nav.left).toBe(true);
    r = await open();
    await press(r, "details-address-change");
    await userEvent.type(r.byTestId("details-address-line2"), "Apt 2");
    await r.nav.requestBack();
    expect(r.nav.left).toBe(false);
    expect(r.queryByTestId("discard-dialog")).not.toBeNull();
  });

  it("[A7] shows no hidden address, and says who else it is hidden from", async () => {
    let r = await open(api(childDetails({ hidden: { orgNames: ["Chargers"], school: false } })));
    expect(r.queryByTestId("details-address-hidden")).not.toBeNull();
    expect(r.queryByTestId("details-address-change")).toBeNull();
    expect(r.queryByTestId("details-school-change")).not.toBeNull();
    r = await open(
      api(
        childDetails({
          items: { address: storedItem(ADDRESS) },
          seenBy: ["Pat Rivera"],
          hiddenFrom: [{ guardianName: "Sam Rivera", orgName: "Chargers", school: false }],
        }),
      ),
    );
    expect(r.queryByTestId("details-address-hidden-from")).not.toBeNull();
    expect(r.queryByTestId("details-address-seen-by")).not.toBeNull();
    expect(r.queryByTestId("details-school-hidden-from")).toBeNull();
  });

  it("a conflict keeps the change and saves it on the next try", async () => {
    const a = api();
    const r = await open(a);
    await press(r, "details-health-change");
    await press(r, "details-health-nothing");
    await userEvent.type(r.byTestId("details-health-note"), "Peanuts");
    a.reg.details[ID.c1] = childDetails({
      items: { health: storedItem({ nothing: false, note: "Bees" }, 7) },
    });
    await press(r, "details-save");
    expect(r.queryByTestId("details-notice")).not.toBeNull();
    expect(r.byTestId("details-health-note").props.value).toBe("Peanuts");
    await press(r, "details-save");
    expect(puts(a).at(-1)).toEqual({
      items: { health: { version: 7, value: { nothing: false, note: "Peanuts" } } },
    });
  });

  it("what is typed while it saves keeps the page open", async () => {
    const a = api();
    const r = await open(a);
    await press(r, "details-health-clear");
    const release = holdPuts(a);
    await press(r, "details-save");
    await press(r, "details-address-change");
    await userEvent.type(r.byTestId("details-address-line2"), "Apt 2");
    await act(async () => release());
    expect(r.router.wentBack()).toBe(false);
    expect(r.byTestId("details-address-line2").props.value).toBe("Apt 2");
    await press(r, "details-save");
    expect(r.router.wentBack()).toBe(true);
  });

  it("an address hidden meanwhile is dropped from the form, and another's change is not overwritten unseen", async () => {
    const a = api();
    const r = await open(a);
    await press(r, "details-address-change");
    await userEvent.type(r.byTestId("details-address-line2"), "Apt 2");
    await press(r, "details-health-change");
    await press(r, "details-health-nothing");
    await userEvent.type(r.byTestId("details-health-note"), "Peanuts");
    a.reg.details[ID.c1] = childDetails({
      hidden: { orgNames: ["Chargers"], school: false },
      items: { health: storedItem({ nothing: false, note: "Bees" }, 7) },
    });
    a.fail("PUT", /details$/, { status: 403, code: "address_hidden" });
    await press(r, "details-save");
    expect(r.queryByTestId("details-address-hidden")).not.toBeNull();
    expect(r.queryByTestId("details-address-line1")).toBeNull();
    expect(r.queryByTestId("details-health-saved-now")).not.toBeNull();
  });
});

itIsAccessibleLargest("[047]", "a child's details", async (v) => open(api(), v));
