/**
 * T051 [US2] Invite a guardian: `@/app/(tabs)/kids/[childId]/invite`, params `{ childId }` and optionally
 * `{ inviteId }` (manage mode for an existing pending invite, opened from the guardian list).
 * US2-1 (share sheet with the link), US2-7 (revoke), US2-8 (Share again rotates the link), FR-015,
 * FR-023 (limit), spec "Changed after approval" 2026-11-29 (in-app Copy link beside Share),
 * FR-031 (row "Invite a guardian": focus the name field; Back discards when typed).
 * Test ids: invite-name, relationship-<value>, invite-contact (email only, 025), invite-submit, invite-error, invite-sent, invite-copy-link, invite-share-again,
 * invite-revoke, errors invite-name-error / invite-relationship-error / invite-contact-error.
 */
import { describe, expect, it } from "@jest/globals";
import Invite from "@/app/(tabs)/kids/[childId]/invite";
import { allText, fill, itIsAccessible, newApi, press, textOf } from "../_support";
import { aliceMe, c1AsAlice, ID, openInvite } from "../fixtures";
import { createFakeDevice, renderApp } from "../render";

const URL_RE = /https:\/\/\S+\/i#t=[A-Za-z0-9_-]{43}/;
const api = () => newApi({ me: aliceMe, children: [c1AsAlice()] });
const open = (a = api(), extra: Record<string, unknown> = {}) =>
  renderApp(<Invite />, { api: a, params: { childId: ID.c1 }, ...extra });

const sendInvite = async (r: Awaited<ReturnType<typeof open>>) => {
  await fill(r, "invite-name", "Carlos Mendez");
  await press(r, "relationship-grandparent");
  await fill(r, "invite-contact", "carlos.invited@example.test");
  await press(r, "invite-submit");
};

describe("[FR-031] Invite: focus and Back", () => {
  it("focuses the name field with the keyboard up", async () => {
    const r = await open();
    expect(r.focus.testID()).toBe("invite-name");
    expect(r.focus.keyboardRaised()).toBe(true);
  });

  it("Back asks to discard once something is typed, and leaves at once when empty", async () => {
    let r = await open();
    await r.nav.requestBack();
    expect(r.nav.left).toBe(true);
    r = await open();
    await fill(r, "invite-name", "Car");
    await r.nav.requestBack();
    expect(r.nav.left).toBe(false);
    expect(r.queryByTestId("discard-dialog")).not.toBeNull();
  });
});

describe("[US2-1] [FR-015] creating and sharing an invite", () => {
  it("sends name, relationship and the contact it is meant for, then opens the share sheet with the link", async () => {
    const a = api();
    const device = createFakeDevice();
    const r = await open(a, { device });
    await sendInvite(r);
    expect(a.callsTo("POST", `/v1/children/${ID.c1}/invites`)[0]?.body).toEqual({
      inviteeName: "Carlos Mendez",
      relationship: "grandparent",
      contact: { kind: "email", value: "carlos.invited@example.test" },
    });
    expect(device.share.calls.length).toBe(1);
    expect(device.share.calls[0]?.message).toMatch(URL_RE);
    expect(r.queryByTestId("invite-sent")).not.toBeNull();
  });

  it("[025 FR-005] there is no phone choice; a phone number is refused and nothing is sent", async () => {
    const a = api();
    const r = await open(a);
    expect(r.queryByTestId("invite-contact-phone")).toBeNull();
    expect(r.queryByTestId("invite-contact-email")).toBeNull();
    await fill(r, "invite-name", "Carlos Mendez");
    await press(r, "relationship-father");
    await fill(r, "invite-contact", "(415) 555-2671");
    await press(r, "invite-submit");
    expect(a.callsTo("POST", /\/invites$/)).toEqual([]);
    expect(allText(r)).toContain("Enter a valid email address.");
  });

  it("[025 FR-013] the field says 'Their email address', that only that address can accept, and nobody confirms", async () => {
    const text = allText(await open());
    expect(text).toContain("Their email address");
    expect(text).toContain(
      "Only someone who signs in with this email address can accept the invite.",
    );
    expect(text).toContain("Send the invite link yourself, from your own phone.");
    expect(text).not.toMatch(/confirm/i);
  });

  it("[025 FR-013] the sent line names the address that can accept", async () => {
    const r = await open();
    await sendInvite(r);
    expect(textOf(r.byTestId("invite-sent"))).toMatch(
      /Carlos Mendez \(grandparent\) has been invited\. The link works until .+\. Only someone who signs in with carlos\.invited@example\.test can accept it\./,
    );
  });

  it("the share message never names the child (it can be forwarded)", async () => {
    const device = createFakeDevice();
    const r = await open(api(), { device });
    await sendInvite(r);
    expect(device.share.calls[0]?.message).not.toMatch(/Sam|Rivera|2016/);
    expect(allText(r)).not.toMatch(/2016/);
  });

  it.each([
    ["no name", { name: "" }, "invite-name-error"],
    ["no relationship", { relationship: false }, "invite-relationship-error"],
    ["a bad email", { contact: "carlos" }, "invite-contact-error"],
  ])("%s is refused and nothing is sent", async (_n, change, errorId) => {
    const a = api();
    const r = await open(a);
    const o = { name: "Carlos Mendez", relationship: true, contact: "c@example.test", ...change };
    if (o.name) await fill(r, "invite-name", o.name);
    if (o.relationship) await press(r, "relationship-grandparent");
    await fill(r, "invite-contact", o.contact);
    await press(r, "invite-submit");
    expect(a.callsTo("POST", /\/invites$/)).toEqual([]);
    expect(r.queryByTestId(errorId)).not.toBeNull();
  });

  it("[FR-014] a 403 not_managing (role changed meanwhile) is shown, nothing is shared", async () => {
    const a = api();
    a.fail("POST", `/v1/children/${ID.c1}/invites`, { status: 403, code: "not_managing" });
    const device = createFakeDevice();
    const r = await open(a, { device });
    await sendInvite(r);
    expect(r.queryByTestId("invite-error")).not.toBeNull();
    expect(device.share.calls).toEqual([]);
  });

  it("[FR-023] a 409 guardian_limit explains the limit", async () => {
    const a = api();
    a.fail("POST", `/v1/children/${ID.c1}/invites`, { status: 409, code: "guardian_limit" });
    const r = await open(a);
    await sendInvite(r);
    expect(JSON.stringify(r.byTestId("invite-error").children)).toMatch(
      /up to 8 guardians and pending invites/i,
    );
  });

  it("offline: banner and Retry; nothing shared", async () => {
    const a = api();
    const device = createFakeDevice();
    const r = await open(a, { device });
    a.setOffline(true);
    await sendInvite(r);
    expect(JSON.stringify(r.view.toJSON())).toMatch(/offline/i);
    expect(device.share.calls).toEqual([]);
  });
});

describe("Changed after approval 2026-11-29: in-app Copy link", () => {
  it("Copy link puts the same link that went into the share message on the clipboard", async () => {
    const device = createFakeDevice();
    const r = await open(api(), { device });
    await sendInvite(r);
    await press(r, "invite-copy-link");
    expect(device.clipboard.text).toMatch(URL_RE);
    expect(device.share.calls[0]?.message.endsWith(device.clipboard.text ?? "?")).toBe(true);
  });
});

describe("[US2-8] Share again", () => {
  it("makes a new link, opens the share sheet again, and Copy link then copies the new one", async () => {
    const a = api();
    const device = createFakeDevice();
    const r = await open(a, { device });
    await sendInvite(r);
    await press(r, "invite-copy-link");
    const first = device.clipboard.text;
    await press(r, "invite-share-again");
    expect(a.callsTo("POST", /\/v1\/invites\/[^/]+\/reshare$/).length).toBe(1);
    expect(device.share.calls.length).toBe(2);
    expect(device.share.calls[1]?.message).toMatch(URL_RE);
    expect(device.share.calls[1]?.message).not.toBe(device.share.calls[0]?.message);
    await press(r, "invite-copy-link");
    expect(device.clipboard.text).not.toBe(first);
    expect(device.share.calls[1]?.message.endsWith(device.clipboard.text ?? "?")).toBe(true);
  });

  it("manage mode (opened from a pending invite) offers Share again and Revoke", async () => {
    const a = newApi({
      me: aliceMe,
      children: [c1AsAlice({ openInvites: [openInvite({ inviteId: ID.invite1 })] })],
    });
    const device = createFakeDevice();
    const r = await open(a, { device, params: { childId: ID.c1, inviteId: ID.invite1 } });
    expect(allText(r)).toMatch(/Carlos Mendez/);
    await press(r, "invite-share-again");
    expect(a.callsTo("POST", `/v1/invites/${ID.invite1}/reshare`).length).toBe(1);
    expect(device.share.calls.length).toBe(1);
  });
});

describe("[US2-7] Revoke", () => {
  it("revokes the pending invite and returns to the child profile", async () => {
    const a = newApi({
      me: aliceMe,
      children: [c1AsAlice({ openInvites: [openInvite({ inviteId: ID.invite1 })] })],
    });
    const r = await open(a, { params: { childId: ID.c1, inviteId: ID.invite1 } });
    await press(r, "invite-revoke");
    expect(a.callsTo("POST", `/v1/invites/${ID.invite1}/revoke`).length).toBe(1);
    expect(
      r.router.wentBack() || new RegExp(`/kids/${ID.c1}$`).test(r.router.lastHref() ?? ""),
    ).toBe(true);
  });
});

itIsAccessible("[FR-030]", "invite form", (v) => open(api(), v));
