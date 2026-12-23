/** 049 A2-A4: "Read and sign" at sign-up. */
import { describe, expect, it } from "@jest/globals";
import { File, Paths } from "expo-file-system";
import { fill, press, textOf } from "../_support";
import { expectAccessible } from "../a11y";
import { leoChild, openLinkPage, REG, sofiaChild } from "../fake-api/registrations";
import { type Flow, isDisabled, linkApi, open, toCheck } from "../sign-up-support";
import { intercept, paper, refusal, servePapers } from "../waivers-support";

const CONCUSSION = paper("concussion", 1, { childSigns: true });
const PHOTO = paper("photo", 2);
const PAPERS = [CONCUSSION, PHOTO];

function setup(waivers = PAPERS) {
  const api = linkApi({ waivers });
  const opened = servePapers(api);
  return { api, opened };
}
const relink = (api: ReturnType<typeof linkApi>, waivers: unknown[]) => {
  api.reg.link = openLinkPage({ children: [leoChild(), sofiaChild()], waivers });
};
const sent = (api: ReturnType<typeof linkApi>) =>
  api.reg.requests
    .filter((r) => r.path === "POST /v1/registrations")
    .map((r) => r.body as { id: string; signatures?: { papers: Record<string, unknown>[] } });

/** Opens the PDF, closes it, types the names and signs. */
async function sign(r: Flow, kind: string, child?: string) {
  await press(r, `sign-${kind}-open`);
  await press(r, "pdf-close");
  await fill(r, `sign-${kind}-name`, "Priya Ortega");
  if (child) await fill(r, `sign-${kind}-child-name`, child);
  await press(r, `sign-${kind}-button`);
}
async function signAll(r: Flow) {
  await sign(r, "concussion", "Leo");
  await press(r, "sign-photo-decline");
  await press(r, "sign-continue");
}

describe("[049 A2] Read and sign", () => {
  it("is skipped when the season has no papers, and nothing is sent for them", async () => {
    const api = linkApi();
    const r = await open(api);
    await toCheck(r);
    expect(r.queryByTestId("signup-step-sign")).toBeNull();
    expect(r.queryByTestId("signup-step-4")).not.toBeNull();
    await press(r, "register-submit");
    expect(sent(api)[0]).not.toHaveProperty("signatures");
  });

  it("blocks signing until the PDF was opened and a full name typed", async () => {
    const { api, opened } = setup();
    const r = await open(api);
    await toCheck(r);
    await fill(r, "sign-concussion-name", "Priya Ortega");
    await fill(r, "sign-concussion-child-name", "Leo");
    expect(isDisabled(r, "sign-concussion-button")).toBe(true);
    await press(r, "sign-concussion-open");
    expect(opened).toEqual([CONCUSSION.fileId]);
    await press(r, "pdf-close");
    expect(isDisabled(r, "sign-concussion-button")).toBe(false);
    expect(isDisabled(r, "sign-continue")).toBe(true);
  });

  it("does not count an opening the server refused", async () => {
    const api = linkApi({ waivers: PAPERS });
    servePapers(api, () => refusal(429, "rate_limited"));
    const r = await open(api);
    await toCheck(r);
    await press(r, "sign-concussion-open");
    expect(r.queryByTestId("pdf-error")).not.toBeNull();
    await press(r, "pdf-close");
    await fill(r, "sign-concussion-name", "Priya Ortega");
    await fill(r, "sign-concussion-child-name", "Leo");
    expect(isDisabled(r, "sign-concussion-button")).toBe(true);
  });

  it("does not count a PDF that could not be shown", async () => {
    const { api } = setup();
    const r = await open(api);
    await toCheck(r);
    (globalThis as { pdfFails?: boolean }).pdfFails = true;
    try {
      await press(r, "sign-concussion-open");
      expect(r.queryByTestId("pdf-error")).not.toBeNull();
      await press(r, "pdf-close");
    } finally {
      (globalThis as { pdfFails?: boolean }).pdfFails = false;
    }
    await fill(r, "sign-concussion-name", "Priya Ortega");
    await fill(r, "sign-concussion-child-name", "Leo");
    expect(isDisabled(r, "sign-concussion-button")).toBe(true);
  });

  it("shows the new paper when the one being opened was replaced", async () => {
    const api = linkApi({ waivers: PAPERS });
    const next = { ...CONCUSSION, fileId: "f0000000-0000-4000-8000-000000000009" };
    const asked = servePapers(api, (fileId) =>
      fileId === next.fileId ? undefined : refusal(409, "edit_conflict", { waivers: "changed" }),
    );
    const r = await open(api);
    await toCheck(r);
    relink(api, [next, ...PAPERS.slice(1)]);
    await press(r, "sign-concussion-open");
    expect(r.queryByTestId("pdf-viewer")).toBeNull();
    expect(r.queryByTestId("sign-notice")).not.toBeNull();
    await press(r, "sign-concussion-open");
    expect(asked.at(-1)).toBe(next.fileId);
    expect(r.queryByTestId("pdf-web")).not.toBeNull();
  });

  it("sends typed names, a child too young, and a no to photos", async () => {
    const { api } = setup();
    const r = await open(api);
    await toCheck(r);
    await press(r, "sign-concussion-open");
    await press(r, "pdf-close");
    await fill(r, "sign-concussion-name", "Priya Ortega");
    expect(isDisabled(r, "sign-concussion-button")).toBe(true);
    await press(r, "sign-concussion-too-young");
    await press(r, "sign-concussion-button");
    // Only the photo release can be declined, without opening it, and the answer can be taken back.
    expect(r.queryByTestId("sign-concussion-decline")).toBeNull();
    expect(r.queryByTestId("sign-photo-child-name")).toBeNull();
    await press(r, "sign-photo-decline");
    await press(r, "sign-photo-change");
    expect(isDisabled(r, "sign-continue")).toBe(true);
    await press(r, "sign-photo-decline");
    await press(r, "sign-continue");
    await press(r, "register-submit");
    expect(sent(api)[0]?.signatures?.papers).toEqual([
      expect.objectContaining({
        kind: "concussion",
        fileId: CONCUSSION.fileId,
        childAsked: true,
        answer: "signed",
        typedName: "Priya Ortega",
        childTypedName: null,
        childTooYoung: true,
      }),
      expect.objectContaining({ kind: "photo", answer: "declined", typedName: null }),
    ]);
  });
});

describe("[049 A4] what changed is signed again", () => {
  it("keeps the other signatures, and gives the changed send a new id", async () => {
    const { api } = setup();
    const r = await open(api);
    await toCheck(r);
    await signAll(r);
    const replaced = { ...CONCUSSION, fileId: paper("concussion", 9).fileId };
    relink(api, [replaced, PHOTO]);
    api.fail("POST", "/v1/registrations", {
      status: 409,
      code: "edit_conflict",
      fields: { waivers: "changed" },
    });
    await press(r, "register-submit");
    expect(r.queryByTestId("signup-step-sign")).not.toBeNull();
    expect(r.queryByTestId("sign-notice")).not.toBeNull();
    expect(r.queryByTestId("sign-photo-done")).not.toBeNull();
    expect(r.queryByTestId("sign-concussion-done")).toBeNull();
    // The new PDF has not been opened.
    expect(isDisabled(r, "sign-concussion-button")).toBe(true);
    await press(r, "sign-concussion-open");
    await press(r, "pdf-close");
    await press(r, "sign-concussion-button");
    await press(r, "sign-continue");
    await press(r, "register-submit");
    expect(sent(api).at(-1)?.signatures?.papers[0]).toMatchObject({ fileId: replaced.fileId });
  });

  it("asks for a paper to be opened again when the opening no longer counts", async () => {
    const { api } = setup();
    const r = await open(api);
    await toCheck(r);
    await signAll(r);
    api.fail("POST", "/v1/registrations", {
      status: 409,
      code: "waiver_not_opened" as never,
      fields: { concussion: "not_opened" },
    });
    await press(r, "register-submit");
    expect(r.queryByTestId("sign-concussion-unread")).not.toBeNull();
    expect(isDisabled(r, "sign-concussion-button")).toBe(true);
    expect(r.queryByTestId("sign-photo-done")).not.toBeNull();
  });

  it("goes back to the papers when a name is refused", async () => {
    const { api } = setup();
    const r = await open(api);
    await toCheck(r);
    await signAll(r);
    api.fail("POST", "/v1/registrations", {
      status: 422,
      code: "validation_failed",
      fields: { typedName: "invalid" },
    });
    await press(r, "register-submit");
    expect(r.queryByTestId("sign-notice")).not.toBeNull();
    expect(isDisabled(r, "sign-continue")).toBe(true);
  });

  it("drops the step when the club asks for nothing any more", async () => {
    const { api } = setup();
    const r = await open(api);
    await toCheck(r);
    await signAll(r);
    relink(api, []);
    api.fail("POST", "/v1/registrations", {
      status: 409,
      code: "edit_conflict",
      fields: { waivers: "changed" },
    });
    await press(r, "register-submit");
    expect(r.queryByTestId("register-notice")).not.toBeNull();
    await press(r, "register-submit");
    expect(sent(api).at(-1)).not.toHaveProperty("signatures");
  });

  it("sends the parent to sign when papers appear at the last moment", async () => {
    const api = linkApi();
    servePapers(api);
    const r = await open(api);
    await toCheck(r);
    relink(api, [PHOTO]);
    api.fail("POST", "/v1/registrations", {
      status: 409,
      code: "edit_conflict",
      fields: { waivers: "changed" },
    });
    await press(r, "register-submit");
    expect(r.queryByTestId("signup-step-sign")).not.toBeNull();
  });

  it("retries an unchanged send with the same id, and a changed signature with a new one", async () => {
    const { api } = setup();
    const r = await open(api);
    await toCheck(r);
    await signAll(r);
    api.fail("POST", "/v1/registrations", "network", 2);
    const bodies: { id: string }[] = [];
    intercept(api, (q) => {
      if (q.method === "POST" && q.path === "/v1/registrations")
        bodies.push(JSON.parse(q.init.body as string) as { id: string });
      return undefined;
    });
    await press(r, "register-submit");
    await press(r, "register-submit");
    await press(r, "signup-back");
    await press(r, "sign-photo-change");
    await sign(r, "photo");
    await press(r, "sign-continue");
    await press(r, "register-submit");
    expect(bodies[1]?.id).toBe(bodies[0]?.id);
    expect(bodies[2]?.id).not.toBe(bodies[0]?.id);
  });

  it("keeps signatures per child", async () => {
    const { api } = setup();
    const r = await open(api);
    await toCheck(r);
    await sign(r, "concussion", "Leo");
    for (let i = 0; i < 3; i++) await press(r, "signup-back");
    await toCheck(r, REG.sofia);
    expect(r.queryByTestId("sign-concussion-done")).toBeNull();
    expect(textOf(r.byTestId("sign-concussion"))).not.toContain("Priya Ortega");
  });

  it("has labelled controls that are large enough", async () => {
    const { api } = setup();
    const r = await open(api);
    await toCheck(r);
    await expectAccessible(r);
  });

  it("removes the cached PDF when the viewer closes", async () => {
    const { api } = setup();
    const r = await open(api);
    await toCheck(r);
    await press(r, "sign-concussion-open");
    const file = new File(Paths.cache, "waiver-concussion.pdf");
    expect(file.exists).toBe(true);
    await press(r, "pdf-close");
    expect(file.exists).toBe(false);
  });
});
