// areas: notices
/**
 * T029 push dispatcher and push registration (FR-024, FR-034, Principle VII, contracts/push.md "Delivery lifecycle",
 * ADR 0008/0009). Tests-first: `./setup.js`, the dispatcher and the routes do not exist yet.
 * The fake sender stands in for Expo (PUSH_SENDER=fake); `w.runDispatcher()` / `w.runReceiptCheck()` run one pass.
 */
import { NoticesResponse, PUSH_CONSENT_WORDING_VERSION, PushMessage } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import { expectError, parsed } from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await w.close();
});

const WORDING = PUSH_CONSENT_WORDING_VERSION;

async function register(a: Actor, consent = true) {
  const res = await a.put(`/v1/push-registrations/${a.installationId}`, {
    expoPushToken: a.pushToken,
    platform: "ios",
    ...(consent ? { consentWordingVersion: WORDING } : {}),
  });
  expect(res.status).toBe(204);
}
/** a (managing, the recipient under test) and b (guardian who makes edits, so that a gets a notice). */
async function pair(tag: string) {
  const a = await w.signIn(`pd-a-${tag}`);
  const b = await w.signIn(`pd-b-${tag}`);
  const child = await w.createChild(a);
  await w.addGuardian(child.id, a, b, "father");
  return { a, b, childId: child.id };
}
let counter = 0;
async function edit(b: Actor, childId: string) {
  const res = await b.patch(`/v1/children/${childId}`, { firstName: `Edit${++counter}` });
  expect(res.status).toBe(200);
}
async function latestNoticeId(a: Actor): Promise<string> {
  return parsed(await a.get("/v1/notices", { query: { limit: 1 } }), 200, NoticesResponse).items[0]
    ?.id as string;
}
async function outbox(noticeId: string) {
  return w.sql<{
    status: string;
    attempts: number;
    ticket_id: string | null;
    last_error_code: string | null;
    due_in_seconds: number;
  }>(
    "select status::text, attempts, ticket_id, last_error_code, extract(epoch from (next_attempt_at - now()))::float as due_in_seconds from app.push_outbox where notice_id = $1 order by id",
    [noticeId],
  );
}
const countRows = async (text: string, params: unknown[]) =>
  ((await w.sql<{ n: number }>(text, params))[0] as { n: number }).n;

describe("sending with consent [FR-024, FR-034]", () => {
  it("one message per notice and phone, with the constant text and only { v: 1, noticeId }", async () => {
    const { a, b, childId } = await pair("1");
    await register(a);
    await w.runDispatcher();
    w.push.clear();
    await edit(b, childId);
    await w.runDispatcher();
    const noticeId = await latestNoticeId(a);
    expect(w.push.messages).toHaveLength(1);
    const msg = PushMessage.parse(w.push.messages[0]);
    expect(msg.to).toBe(a.pushToken);
    expect(msg.data).toEqual({ v: 1, noticeId });
    expect(msg.body).toBe("You have a new update.");
    expect(JSON.stringify(msg)).not.toMatch(
      new RegExp(`${a.firstName}|${b.firstName}|Edit|example\\.test`),
    );
    expect((await outbox(noticeId)).map((r) => r.status)).toEqual(["sent"]);
    await w.runDispatcher();
    expect(w.push.messages).toHaveLength(1); // not sent twice
  });

  it("two phones get two messages (one per registration)", async () => {
    const { a, b, childId } = await pair("2");
    await register(a);
    const secondInstall = crypto.randomUUID();
    const secondToken = `ExponentPushToken[second${Date.now()}]`;
    expect(
      (
        await a.put(`/v1/push-registrations/${secondInstall}`, {
          expoPushToken: secondToken,
          platform: "android",
          consentWordingVersion: WORDING,
        })
      ).status,
    ).toBe(204);
    await w.runDispatcher();
    w.push.clear();
    await edit(b, childId);
    await w.runDispatcher();
    expect(w.push.messages.map((m) => m.to).sort()).toEqual([a.pushToken, secondToken].sort());
  });
});

describe("no send without consent [FR-034, Principle VII]", () => {
  it("a phone that never consented: the row is skipped_no_consent and nothing is sent", async () => {
    const { a, b, childId } = await pair("3");
    await register(a, false);
    w.push.clear();
    await edit(b, childId);
    await w.runDispatcher();
    expect(w.push.messages).toEqual([]);
    expect((await outbox(await latestNoticeId(a))).map((r) => r.status)).toEqual([
      "skipped_no_consent",
    ]);
  });

  it("opt-out then a new notice: nothing is sent; the notice itself still appears in Activity", async () => {
    const { a, b, childId } = await pair("4");
    await register(a);
    expect(
      (await a.delete(`/v1/push-registrations/${a.installationId}`, { query: { optOut: "true" } }))
        .status,
    ).toBe(204);
    const consent = await w.sql<{ granted: boolean }>(
      "select granted from app.consent_event where adult_id = $1 and installation_id = $2 order by id",
      [a.userId, a.installationId],
    );
    expect(consent.map((c) => c.granted)).toEqual([true, false]);
    w.push.clear();
    await edit(b, childId);
    await w.runDispatcher();
    expect(w.push.messages).toEqual([]);
    expect(
      parsed(await a.get("/v1/notices"), 200, NoticesResponse).items.some(
        (n) => n.kind === "child_updated",
      ),
    ).toBe(true);
  });

  it("opt-out takes effect before the next send even for rows already queued", async () => {
    const { a, b, childId } = await pair("5");
    await register(a);
    await w.runDispatcher();
    w.push.clear();
    await edit(b, childId);
    await a.delete(`/v1/push-registrations/${a.installationId}`, { query: { optOut: "true" } });
    await w.runDispatcher();
    expect(w.push.messages).toEqual([]);
  });

  it("a phone re-registered after the opt-out without wording stays muted; a new yes unmutes it (the latest record decides)", async () => {
    const { a, b, childId } = await pair("6");
    await register(a);
    await a.delete(`/v1/push-registrations/${a.installationId}`, { query: { optOut: "true" } });
    await register(a, false);
    w.push.clear();
    await edit(b, childId);
    await w.runDispatcher();
    expect(w.push.messages).toEqual([]);
    expect((await outbox(await latestNoticeId(a))).map((r) => r.status)).toEqual([
      "skipped_no_consent",
    ]);
    await register(a, true);
    w.push.clear();
    await edit(b, childId);
    await w.runDispatcher();
    expect(w.push.messages).toHaveLength(1);
  });

  it("sign out on this phone (optOut=false) removes the registration and leaves the consent record unchanged", async () => {
    const { a, b, childId } = await pair("7");
    await register(a);
    expect(
      (await a.delete(`/v1/push-registrations/${a.installationId}`, { query: { optOut: "false" } }))
        .status,
    ).toBe(204);
    const consent = await w.sql<{ granted: boolean }>(
      "select granted from app.consent_event where adult_id = $1",
      [a.userId],
    );
    expect(consent.map((c) => c.granted)).toEqual([true]);
    w.push.clear();
    await edit(b, childId);
    await w.runDispatcher();
    expect(w.push.messages).toEqual([]);
  });
});

describe("registration [contracts/api.md push-registrations]", () => {
  it("PUT is 204 and idempotent; bad bodies are 422; no token is ever returned or logged", async () => {
    const a = await w.signIn("pd-reg");
    await register(a);
    await register(a, false);
    expect(
      await countRows("select count(*)::int as n from app.push_registration where adult_id = $1", [
        a.userId,
      ]),
    ).toBe(1);
    const url = `/v1/push-registrations/${a.installationId}`;
    expectError(await a.put(url, { expoPushToken: "", platform: "ios" }), 422, "validation_failed");
    expectError(
      await a.put(url, { expoPushToken: "x", platform: "windows" }),
      422,
      "validation_failed",
    );
    expectError(
      await a.put(url, {
        expoPushToken: a.pushToken,
        platform: "ios",
        consentWordingVersion: "other.v9",
      }),
      422,
      "validation_failed",
    );
    expectError(
      await a.put(url, { expoPushToken: a.pushToken, platform: "ios" }, { token: null }),
      401,
      "unauthenticated",
    );
    expect(JSON.stringify((await a.get("/v1/notices")).body)).not.toContain(a.pushToken);
    expect(JSON.stringify(w.logs)).not.toContain(a.pushToken);
  });

  it("a token that belongs to another adult moves to the new adult (a phone handed over)", async () => {
    const x = await w.signIn("pd-move-x");
    const y = await w.signIn("pd-move-y");
    await register(x);
    expect(
      (
        await y.put(`/v1/push-registrations/${y.installationId}`, {
          expoPushToken: x.pushToken,
          platform: "ios",
          consentWordingVersion: WORDING,
        })
      ).status,
    ).toBe(204);
    const rows = await w.sql<{ adult_id: string }>(
      "select adult_id from app.push_registration where expo_push_token = $1",
      [x.pushToken],
    );
    expect(rows.map((r) => r.adult_id)).toEqual([y.userId]);
  });
});

describe("delivery failures [contracts/push.md steps 3 and 4]", () => {
  it("DeviceNotRegistered: the registration is deleted and the row is undeliverable", async () => {
    const { a, b, childId } = await pair("8");
    await register(a);
    await w.runDispatcher();
    w.push.failTicketFor(a.pushToken, { code: "DeviceNotRegistered" });
    await edit(b, childId);
    await w.runDispatcher();
    const rows = await outbox(await latestNoticeId(a));
    expect(rows[0]?.status).toBe("undeliverable");
    expect(rows[0]?.last_error_code).toBe("DeviceNotRegistered");
    expect(
      await countRows("select count(*)::int as n from app.push_registration where adult_id = $1", [
        a.userId,
      ]),
    ).toBe(0);
  });

  it("a transport failure backs off (attempts + 1, next attempt later) and the row is retried when due", async () => {
    const { a, b, childId } = await pair("9");
    await register(a);
    await w.runDispatcher();
    w.push.clear();
    w.push.failTransport(1);
    await edit(b, childId);
    await w.runDispatcher();
    const noticeId = await latestNoticeId(a);
    const rows = await outbox(noticeId);
    expect(rows[0]).toMatchObject({ status: "pending", attempts: 1 });
    expect(rows[0]?.due_in_seconds).toBeGreaterThan(10); // 30 s backoff
    await w.runDispatcher();
    expect(w.push.messages).toEqual([]); // not due yet
    await w.sql("update app.push_outbox set next_attempt_at = now() where notice_id = $1", [
      noticeId,
    ]);
    await w.runDispatcher();
    expect(w.push.messages).toHaveLength(1);
    expect((await outbox(noticeId))[0]?.status).toBe("sent");
  });

  it("MessageRateExceeded on the ticket counts as an attempt and is retried, not lost", async () => {
    const { a, b, childId } = await pair("10");
    await register(a);
    await w.runDispatcher();
    w.push.failTicketFor(a.pushToken, { code: "MessageRateExceeded" });
    await edit(b, childId);
    await w.runDispatcher();
    expect((await outbox(await latestNoticeId(a)))[0]).toMatchObject({
      status: "pending",
      attempts: 1,
      last_error_code: "MessageRateExceeded",
    });
  });

  it("after 4 failed attempts the row is failed (backoff 0 s, 30 s, 2 min, 10 min)", async () => {
    const { a, b, childId } = await pair("11");
    await register(a);
    await w.runDispatcher();
    w.push.failTransport(10);
    await edit(b, childId);
    const noticeId = await latestNoticeId(a);
    for (let i = 0; i < 4; i++) {
      await w.runDispatcher();
      await w.sql(
        "update app.push_outbox set next_attempt_at = now() where notice_id = $1 and status = 'pending'",
        [noticeId],
      );
    }
    await w.runDispatcher();
    expect((await outbox(noticeId))[0]?.status).toBe("failed");
  });

  it("receipts: ok becomes delivered; DeviceNotRegistered deletes the registration and marks undeliverable", async () => {
    const x = await pair("12");
    const y = await pair("13");
    await register(x.a);
    await register(y.a);
    await w.runDispatcher();
    w.push.clear();
    await edit(x.b, x.childId);
    await edit(y.b, y.childId);
    await w.runDispatcher();
    const xn = await latestNoticeId(x.a);
    const yn = await latestNoticeId(y.a);
    const yr = (await outbox(yn))[0];
    expect((await outbox(xn))[0]?.ticket_id).toBeTruthy();
    expect(yr?.ticket_id).toBeTruthy();
    w.push.setReceipt(yr?.ticket_id as string, { status: "error", code: "DeviceNotRegistered" });
    await w.sql(
      "update app.push_outbox set sent_at = now() - interval '20 minutes' where notice_id in ($1, $2)",
      [xn, yn],
    );
    await w.runReceiptCheck();
    expect((await outbox(xn))[0]?.status).toBe("delivered");
    expect((await outbox(yn))[0]?.status).toBe("undeliverable");
    expect(
      await countRows("select count(*)::int as n from app.push_registration where adult_id = $1", [
        y.a.userId,
      ]),
    ).toBe(0);
    expect(
      await countRows(
        "select count(*)::int as n from app.push_outbox where notice_id = $1 and receipt_checked_at is not null",
        [xn],
      ),
    ).toBe(1);
  });

  it("[data-model §3.11] terminal rows older than 24 hours are deleted by the dispatcher", async () => {
    const { a, b, childId } = await pair("14");
    await register(a);
    await w.runDispatcher();
    await edit(b, childId);
    await w.runDispatcher();
    const noticeId = await latestNoticeId(a);
    await w.sql(
      "update app.push_outbox set status = 'delivered', created_at = now() - interval '25 hours', sent_at = now() - interval '25 hours', receipt_checked_at = now() - interval '25 hours' where notice_id = $1",
      [noticeId],
    );
    await w.runDispatcher();
    expect(await outbox(noticeId)).toEqual([]);
  });
});
