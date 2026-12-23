/** 049 A1, A3: a season's waivers. */
import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { userEvent } from "@testing-library/react-native";
import OpenSheet from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/registration";
import Waivers from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/waivers";
import { fill, press } from "../_support";
import { expectAccessible } from "../a11y";
import { File } from "../fake-api/mocks/expo-file-system";
import { registrationApi, regSeasonWorld } from "../fake-api/registrations";
import { renderApp } from "../render";
import { ORG1, SID } from "../seasons-support";
import { intercept, json, paper, refusal } from "../waivers-support";

const params = { orgId: ORG1, seasonId: SID.fall27 };
const saved = (kind: string, n: number, over: Record<string, unknown> = {}) => ({
  ...paper(kind, n),
  version: 3,
  updatedAt: "2027-06-01T15:00:00.000Z",
  ...over,
});

afterEach(() => {
  jest.restoreAllMocks();
});

function setup(waivers: Record<string, unknown>[] = []) {
  const api = registrationApi(regSeasonWorld());
  const state = {
    waivers,
    writes: [] as { method: string; path: string; body: unknown }[],
    uploads: [] as string[],
    refuse: null as unknown,
  };
  intercept(api, (r) => {
    if (r.path.endsWith("/waiver-files")) {
      state.uploads.push((r.init.headers as Record<string, string>)["x-file-name"] ?? "");
      return state.refuse ?? json(201, { fileId: paper("x", 7).fileId });
    }
    if (!r.path.includes("/waivers")) return undefined;
    if (r.method !== "GET") {
      state.writes.push({
        method: r.method,
        path: r.path,
        body: r.init.body ? JSON.parse(r.init.body as string) : undefined,
      });
      if (state.refuse) return state.refuse;
    }
    return json(200, { seasonName: "Fall 2027", waivers: state.waivers });
  });
  return { api, state };
}
const open = (api: ReturnType<typeof setup>["api"]) => renderApp(<Waivers />, { api, params });
const picks = (name = "Club%20Waiver.pdf", size = 9) => {
  const file = new File("file:///cache/", "picked", name);
  file.write("%PDF-1.4 ".padEnd(size, "x"));
  return jest.spyOn(File, "pickFileAsync").mockResolvedValue({ canceled: false, result: file });
};

describe("[049 A1] a season's waivers", () => {
  it("warns while there is no liability waiver, here and where registration is opened", async () => {
    const without = setup();
    expect((await open(without.api)).queryByTestId("no-liability")).not.toBeNull();
    const sheet = await renderApp(<OpenSheet />, {
      api: setup().api,
      params: { ...params, mode: "open" },
    });
    expect(sheet.queryByTestId("no-liability")).not.toBeNull();
    // A warning, never a block.
    expect(sheet.byTestId("registration-sheet-submit").props.accessibilityState.disabled).toBe(
      false,
    );
    const withOne = setup([saved("liability", 1)]);
    expect((await open(withOne.api)).queryByTestId("no-liability")).toBeNull();
  });

  it.each([
    ["concussion", true],
    ["conduct", false],
  ])("adds %s with the child's signature %s at first", async (kind, childSigns) => {
    const { api, state } = setup();
    const r = await open(api);
    // The disk is the render's: the picked file is written after it.
    picks();
    await press(r, `waiver-${kind}-choose`);
    expect(state.uploads).toEqual(["Club%20Waiver.pdf"]);
    expect(state.writes[0]?.body).toEqual({
      expectedVersion: 0,
      fileId: paper("x", 7).fileId,
      childSigns,
      amountCents: null,
    });
  });

  it("does nothing when the picker is closed", async () => {
    const { api, state } = setup();
    const r = await open(api);
    await press(r, "waiver-conduct-choose");
    expect(state.uploads).toEqual([]);
    expect(state.writes).toEqual([]);
  });

  it("needs an amount before equipment can be added", async () => {
    const { api, state } = setup();
    const r = await open(api);
    // The disk is the render's: the picked file is written after it.
    picks();
    expect(r.byTestId("waiver-equipment-choose").props.accessibilityState.disabled).toBe(true);
    await fill(r, "waiver-equipment-amount", "75");
    await press(r, "waiver-equipment-choose");
    expect(state.writes[0]?.body).toMatchObject({ amountCents: 7500 });
  });

  it.each(["too_big", "not_pdf"])("says when the server refuses the file (%s)", async (why) => {
    const { api, state } = setup();
    state.refuse = refusal(422, "validation_failed", { file: why });
    const r = await open(api);
    picks();
    await press(r, "waiver-conduct-choose");
    expect(r.queryByTestId("waiver-conduct-error")).not.toBeNull();
    expect(state.writes).toEqual([]);
  });

  it("does not send a file over 5 MB", async () => {
    const { api, state } = setup();
    const r = await open(api);
    // The disk is the render's: the picked file is written after it.
    picks("big.pdf", 5 * 1024 * 1024 + 1);
    await press(r, "waiver-conduct-choose");
    expect(r.queryByTestId("waiver-conduct-error")).not.toBeNull();
    expect(state.uploads).toEqual([]);
  });

  it("switches the child's signature against the version read", async () => {
    const { api, state } = setup([saved("liability", 1, { childSigns: true })]);
    const r = await open(api);
    await press(r, "waiver-liability-child-signs");
    expect(state.writes[0]).toMatchObject({
      method: "PUT",
      body: { expectedVersion: 3, childSigns: false, fileId: paper("liability", 1).fileId },
    });
  });

  it("keeps an amount being typed when only the child's signature is switched", async () => {
    const { api, state } = setup([saved("equipment", 1, { amountCents: 25_000 })]);
    const r = await open(api);
    await userEvent.clear(r.byTestId("waiver-equipment-amount"));
    await fill(r, "waiver-equipment-amount", "300");
    await press(r, "waiver-equipment-child-signs");
    expect(state.writes[0]?.body).toMatchObject({ amountCents: 25_000 });
    expect(r.byTestId("waiver-equipment-amount").props.value).toBe("300");
    await press(r, "waiver-equipment-save-amount");
    expect(state.writes[1]?.body).toMatchObject({ amountCents: 30_000 });
  });

  it("has labelled controls that are large enough", async () => {
    const r = await open(setup([saved("equipment", 1, { amountCents: 7500 })]).api);
    await expectAccessible(r);
  });

  it("removes only after a confirm", async () => {
    const { api, state } = setup([saved("photo", 2)]);
    const r = await open(api);
    await press(r, "waiver-photo-remove");
    expect(state.writes).toEqual([]);
    await press(r, "waiver-remove-confirm");
    expect(state.writes[0]?.method).toBe("DELETE");
    expect(state.writes[0]?.path).toContain("expectedVersion=3");
  });

  it("shows that another admin changed it", async () => {
    const { api, state } = setup([saved("photo", 2)]);
    state.refuse = refusal(409, "edit_conflict", { waivers: "changed" });
    const r = await open(api);
    await press(r, "waiver-photo-child-signs");
    expect(r.queryByTestId("waivers-conflict")).not.toBeNull();
  });
});
