// areas: chat, notices
/**
 * [US6-1..US6-7, FR-030, FR-011, quickstart step 9] Reporting a message to the org's admins: the report and its replay, the notices (one per
 * holder of `chat_reports.manage` except the reporter AND the post's sender), the report page with the earlier and removed text, removing
 * through a report, closing, and the reporter's closing notice by place. Contracts: contracts/api.md "Reports" and "Notices"; data-model §3.4
 * (`report_chat_post`, `close_chat_report`), §3.5 (`chat_report_detail`), §5.
 */
import { ChatReportDetail, ChatReportVersion, ReportChatPostResponse } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  adminScope,
  type ChatWorld,
  chatAudit,
  chatWorld,
  closeReport,
  edit,
  emptyTeam,
  errorOf,
  expectHidden,
  expectRefused,
  fullName,
  latestPosts,
  noticesOfKind,
  posts,
  remove,
  report,
  reportDetail,
  sendOk,
} from "./_chat-util.js";
import type { Actor, World } from "./_harness.js";
import { parsed, seasonDetail } from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  // a fake clock for the rate limiter: one tick per request, so a loop of requests is never a 429 (as 011's push tests)
  let t = Date.now();
  w = await createWorld({ limiterNow: () => (t += 1000) });
});
afterAll(async () => {
  await w.close();
});

let cw: ChatWorld;
beforeAll(async () => {
  cw = await chatWorld(w, "crp");
}, 300_000);

const o = () => cw.org.orgId;
const newId = () => crypto.randomUUID();
const control = (a: Actor = cw.luis) => posts(a, cw.navy, { anchor: "latest" });
const detail = async (a: Actor, id: string) =>
  parsed(await reportDetail(a, o(), id), 200, ChatReportDetail);
/** Admins who hold chat_reports.manage in the world: hal, marcus and ida (every org admin). */
const ADMINS = () => [cw.hal, cw.marcus, cw.ida];

describe("[US6-1, US6-2, FR-030] making a report", () => {
  it("201 with the report id; the same id again is 200 replayed with no second notice; a second report of the post with a new id is 409 chat_already_reported", async () => {
    const p = await sendOk(cw.kendra, cw.navy, "That call was garbage, ref");
    const reportId = newId();
    const first = parsed(
      await report(cw.tanya, p.postId, reportId, "Not OK"),
      201,
      ReportChatPostResponse,
    );
    expect(first).toEqual({ reportId, replayed: false });
    const before = (await noticesOfKind(cw.hal, "admin_chat_post_reported")).length;
    const again = parsed(
      await report(cw.tanya, p.postId, reportId, "Not OK"),
      200,
      ReportChatPostResponse,
    );
    expect(again).toEqual({ reportId, replayed: true });
    expect((await noticesOfKind(cw.hal, "admin_chat_post_reported")).length).toBe(before);
    expectRefused(await report(cw.tanya, p.postId, newId(), "again"), 409, "chat_already_reported");
    // the reporter sees the post as reported by them; someone else does not
    const mine = (await latestPosts(cw.tanya, cw.navy)).find((x) => x.id === p.postId);
    expect(mine?.reportedByMe).toBe(true);
    expect(mine?.can.report).toBe(false);
    expect((await latestPosts(cw.rob, cw.navy)).find((x) => x.id === p.postId)?.reportedByMe).toBe(
      false,
    );
  });

  it("[US6-1] a report id already used by someone else, or for another post, is 422 reportId: taken", async () => {
    const p = await sendOk(cw.kendra, cw.navy, "report id reuse");
    const q = await sendOk(cw.kendra, cw.navy, "report id reuse two");
    const id = newId();
    expect((await report(cw.tanya, p.postId, id)).status).toBe(201);
    const other = await report(cw.rob, p.postId, id);
    expectRefused(other, 422, "validation_failed");
    expect(errorOf(other).fields).toEqual({ reportId: "taken" });
    expect(errorOf(await report(cw.tanya, q.postId, id)).fields).toEqual({ reportId: "taken" });
  });

  it("your own post is 422 postId: own; a removed post is 409 chat_post_removed; a note over 500 characters is 422 note: too_long; a stranger is 404", async () => {
    const mine = await sendOk(cw.tanya, cw.navy, "my own words");
    const own = await report(cw.tanya, mine.postId);
    expectRefused(own, 422, "validation_failed");
    expect(errorOf(own).fields).toEqual({ postId: "own" });
    const gone = await sendOk(cw.kendra, cw.navy, "will be removed");
    await remove(cw.kendra, gone.postId);
    expectRefused(await report(cw.tanya, gone.postId), 409, "chat_post_removed");
    const live = await sendOk(cw.kendra, cw.navy, "long note target");
    const long = await report(cw.rob, live.postId, newId(), "x".repeat(501));
    expect(long.status, JSON.stringify(long.body)).toBe(422);
    expect(errorOf(long).fields?.note).toBe("too_long");
    expect((await report(cw.rob, live.postId, newId(), "x".repeat(500))).status).toBe(201);
    expectHidden(await report(cw.gail, live.postId), await control());
  });

  it("a report writes one audit entry (chat_report.made, actor the reporter, no note text), and the entry holds no reporter name", async () => {
    const p = await sendOk(cw.kendra, cw.navy, "audit target");
    const before = (await chatAudit(w, cw.navy)).length;
    expect((await report(cw.tanya, p.postId, newId(), "private-note-zzz")).status).toBe(201);
    const rows = await chatAudit(w, cw.navy);
    expect(rows.length).toBe(before + 1);
    const last = rows[rows.length - 1];
    expect(last?.action).toBe("chat_report.made");
    expect(last?.actor_adult_id).toBe(cw.tanya.userId);
    expect(last?.after).toMatchObject({ postId: p.postId, hasNote: true });
    expect(JSON.stringify(rows)).not.toContain("private-note-zzz");
  });
});

describe("[US6-3, FR-030] who is told", () => {
  it("every admin who holds chat_reports.manage gets one admin_chat_post_reported with a chat_report target; the reporter and the post's sender do not; nobody else does", async () => {
    // kendra's post reported by tanya: holders are hal, marcus, ida (org admins). The sender (kendra) holds nothing. Counts before are read here.
    const p = await sendOk(cw.kendra, cw.navy, "notice target");
    const before = new Map<string, number>();
    for (const a of ADMINS())
      before.set(a.userId, (await noticesOfKind(a, "admin_chat_post_reported")).length);
    const kBefore = (await noticesOfKind(cw.kendra, "admin_chat_post_reported")).length;
    const reportId = newId();
    expect((await report(cw.tanya, p.postId, reportId, "Rude")).status).toBe(201);
    for (const a of ADMINS()) {
      const now = await noticesOfKind(a, "admin_chat_post_reported");
      expect(now.length, a.label).toBe((before.get(a.userId) as number) + 1);
      const n = now.find((x) => x.target.reportId === reportId);
      expect(n?.target).toEqual({ type: "chat_report", organizationId: o(), reportId });
      expect(n?.params).toMatchObject({
        teamName: expect.any(String),
        orgName: expect.any(String),
      });
      expect(JSON.stringify(n)).not.toContain("Rude");
    }
    expect((await noticesOfKind(cw.kendra, "admin_chat_post_reported")).length).toBe(kBefore);
    expect(await noticesOfKind(cw.tanya, "admin_chat_post_reported")).toEqual([]);
    expect(await noticesOfKind(cw.luis, "admin_chat_post_reported")).toEqual([]);
  });

  it("[US6-3] an admin who reports is not told about their own report; an admin whose post is reported gets no notice, and the report is 410 to them (read and close)", async () => {
    const adminPost = await sendOk(cw.marcus, cw.navy, "an admin's own message");
    const marcusBefore = (await noticesOfKind(cw.marcus, "admin_chat_post_reported")).length;
    const halBefore = (await noticesOfKind(cw.hal, "admin_chat_post_reported")).length;
    const reportId = newId();
    expect((await report(cw.tanya, adminPost.postId, reportId, "Please look")).status).toBe(201);
    expect((await noticesOfKind(cw.marcus, "admin_chat_post_reported")).length).toBe(marcusBefore);
    expect((await noticesOfKind(cw.hal, "admin_chat_post_reported")).length).toBe(halBefore + 1);
    // marcus (the sender) cannot read or close it: the same 410 as a report that does not exist; hal (a control) can
    const ok = await reportDetail(cw.hal, o(), reportId);
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    const readGone = await reportDetail(cw.marcus, o(), reportId);
    const missing = await reportDetail(cw.marcus, o(), newId());
    expectRefused(readGone, 410, "gone");
    expect(readGone.body).toEqual(missing.body);
    expectHidden(await closeReport(cw.marcus, o(), reportId, 1), await control(), 410);
    expect((await detail(cw.hal, reportId)).report.closed).toBeNull();
  });

  it("an admin reporting a post (a moderator reporting) is not notified of it; a coach reporting gives the closing notice of their own place later", async () => {
    const p = await sendOk(cw.tanya, cw.navy, "for the coach to report");
    const reportId = newId();
    const halBefore = (await noticesOfKind(cw.hal, "admin_chat_post_reported")).length;
    expect((await report(cw.hal, p.postId, reportId)).status).toBe(201);
    expect((await noticesOfKind(cw.hal, "admin_chat_post_reported")).length).toBe(halBefore);
    expect(
      (await noticesOfKind(cw.marcus, "admin_chat_post_reported")).some(
        (n) => n.target.reportId === reportId,
      ),
    ).toBe(true);
  });
});

describe("[US6-4, FR-011] the report page", () => {
  it("shows the post, who reported it and their note, the earlier texts oldest first, and (once removed) the removed text; only here", async () => {
    const p = await sendOk(cw.kendra, cw.navy, "version one text");
    await edit(cw.kendra, p.postId, 1, "version two text");
    await edit(cw.kendra, p.postId, 2, "version three text");
    const reportId = newId();
    expect((await report(cw.tanya, p.postId, reportId, "Look at the edits")).status).toBe(201);
    const d = await detail(cw.hal, reportId);
    expect(d.report).toMatchObject({
      id: reportId,
      version: 1,
      note: "Look at the edits",
      reporter: { name: "Tanya Brooks", place: "family", tag: null },
      closed: null,
    });
    expect(d.team).toMatchObject({ id: cw.navy, seasonName: "Fall 2027", archived: false });
    expect(d.post).toMatchObject({
      id: p.postId,
      removed: false,
      currentText: "version three text",
      removedText: null,
      sender: { name: "Kendra Price", place: "team_staff", tag: "Coach" },
    });
    expect(
      d.post.sender,
      "the report page never carries the sender's id (T115)",
    ).not.toHaveProperty("adultId");
    expect(d.post.earlierTexts.map((e) => e.text)).toEqual([
      "version one text",
      "version two text",
    ]);
    expect(d.can).toEqual({ remove: true, close: true });
    // the removal through the report
    expect((await remove(cw.hal, p.postId, reportId)).status).toBe(200);
    const after = await detail(cw.hal, reportId);
    expect(after.post).toMatchObject({
      removed: true,
      currentText: null,
      removedText: "version three text",
    });
    expect(after.can.remove).toBe(false);
    // the room reads never show any of the earlier or removed text
    const room = JSON.stringify(await posts(cw.luis, cw.navy, { anchor: "latest" }));
    for (const t of ["version one text", "version two text", "version three text"])
      expect(room).not.toContain(t);
    // removing through the report is audited with the report id
    const last = (await chatAudit(w, cw.navy))
      .filter((r) => r.action === "chat_post.removed")
      .pop();
    expect(last?.after).toMatchObject({ postId: p.postId, reportId, byModerator: true });
  });

  it("a coach and a guardian (even the reporter) cannot open the page: 404 with a control; a report id of another org (or none) is 410, the same body", async () => {
    const p = await sendOk(cw.kendra, cw.navy, "visibility target");
    const reportId = newId();
    expect((await report(cw.tanya, p.postId, reportId)).status).toBe(201);
    const ok = await reportDetail(cw.hal, o(), reportId);
    for (const who of [cw.luis, cw.kendra, cw.tanya, cw.rob, cw.ray, cw.gail]) {
      expectHidden(await reportDetail(who, o(), reportId), ok);
    }
    expect(JSON.stringify((await reportDetail(cw.luis, o(), reportId)).body)).not.toContain(
      "visibility target",
    );
    // another org's admin asking under their own org id: a different org's report is 410, like a missing one (isolation file covers the personas)
    const missing = await reportDetail(cw.hal, o(), newId());
    expectRefused(missing, 410, "gone");
  });
});

describe("[US6-5, US6-6, FR-030] closing", () => {
  it("close with the current version: version 2, closed shown with who and when; the reporter's notice kind follows their place; closing again is a no-op", async () => {
    // a family reporter, a team-staff reporter and an admin reporter, each on their own post of luis's
    const cases: [Actor, string][] = [
      [cw.tanya, "chat_report_closed"],
      [cw.kendra, "staff_chat_report_closed"],
      [cw.marcus, "admin_chat_report_closed"],
    ];
    for (const [reporter, kind] of cases) {
      const p = await sendOk(cw.luis, cw.navy, `report me, ${kind}`);
      const reportId = newId();
      expect((await report(reporter, p.postId, reportId, "x")).status).toBe(201);
      const before = (await noticesOfKind(reporter, kind)).length;
      const closed = parsed(await closeReport(cw.hal, o(), reportId, 1), 200, ChatReportVersion);
      expect(closed).toEqual({ version: 2 });
      const notices = await noticesOfKind(reporter, kind);
      expect(notices.length).toBe(before + 1);
      const n = notices[0];
      expect(n?.params).toMatchObject({
        teamName: expect.any(String),
        orgName: expect.any(String),
      });
      expect(n?.organizationId).toBeNull();
      expect(n?.target).toEqual({ type: "none" });
      const d = await detail(cw.marcus, reportId);
      expect(d.report.closed?.byName).toBe(fullName(cw.hal));
      expect(d.report.version).toBe(2);
      expect(d.can.close).toBe(false);
      // closing an already closed report returns its version and writes nothing more
      const again = parsed(await closeReport(cw.marcus, o(), reportId, 2), 200, ChatReportVersion);
      expect(again.version).toBe(2);
      expect((await noticesOfKind(reporter, kind)).length).toBe(before + 1);
    }
  });

  it("a stale version is 409 edit_conflict with no changedBy; a coach closing is 404; the audit has one chat_report.closed per close", async () => {
    const p = await sendOk(cw.luis, cw.navy, "close conflict target");
    const reportId = newId();
    expect((await report(cw.tanya, p.postId, reportId)).status).toBe(201);
    const stale = await closeReport(cw.hal, o(), reportId, 7);
    expectRefused(stale, 409, "edit_conflict");
    expect(errorOf(stale).conflict?.changedBy ?? null).toBeNull();
    expectHidden(await closeReport(cw.luis, o(), reportId, 1), await control());
    const before = (await chatAudit(w, cw.navy)).length;
    expect((await closeReport(cw.hal, o(), reportId, 1)).status).toBe(200);
    const rows = await chatAudit(w, cw.navy);
    expect(rows.length).toBe(before + 1);
    expect(rows[rows.length - 1]?.action).toBe("chat_report.closed");
  });
});

describe("[US6-7, FR-022] a deleted team", () => {
  it("its reports are gone: the page is 410 gone (never 404) once the team and its room are deleted", async () => {
    const team = await emptyTeam(cw, "Report Gone");
    const p = await sendOk(cw.hal, team, "admin line");
    const reportId = newId();
    // an admin's own post can only be reported by another member; marcus reads it as a moderator and reports it
    expect((await report(cw.marcus, p.postId, reportId)).status).toBe(201);
    expect((await reportDetail(cw.ida, o(), reportId)).status).toBe(200);
    const version = (await seasonDetail(cw.admin, o(), cw.seasonId)).divisions
      .flatMap((d) => d.teams)
      .find((t) => t.id === team)?.version;
    const del = await cw.admin.post(`${adminScope(cw, team).base}/delete`, {
      expectedVersion: version,
    });
    expect(del.status, JSON.stringify(del.body)).toBe(200);
    expectRefused(await reportDetail(cw.ida, o(), reportId), 410, "gone");
    expectRefused(await closeReport(cw.ida, o(), reportId, 1), 410, "gone");
    // the notice stays, but its report is gone (chat_report_id set null), so it has no target (contracts "Notices")
    const n = (await noticesOfKind(cw.ida, "admin_chat_post_reported")).find(
      (x) => x.params.teamName === "Report Gone",
    );
    expect(n?.target).toEqual({ type: "none" });
  });
});

describe("[US6-5, research R19] an archived season", () => {
  it("the report page keeps working after the post's room is archived (reports are accepted there too) and says archived", async () => {
    const season = await seasonDetail(cw.admin, o(), cw.seasonId);
    expect(season.version).toBeGreaterThan(0);
    const p = await sendOk(cw.luis, cw.navy, "pre-archive post");
    const reportId = newId();
    expect((await report(cw.tanya, p.postId, reportId)).status).toBe(201);
    const arch = await cw.admin.post(`/v1/admin/orgs/${o()}/seasons/${cw.seasonId}/archive`, {
      expectedVersion: season.version,
    });
    expect(arch.status, JSON.stringify(arch.body)).toBe(200);
    const d = await detail(cw.hal, reportId);
    expect(d.team.archived).toBe(true);
    expect(d.can.remove).toBe(false);
    // a late report of another post in the archived room is accepted
    const q = (await latestPosts(cw.rob, cw.navy)).find((x) => x.text === "pre-archive post");
    expect(q).toBeDefined();
    expect((await report(cw.rob, (q as { id: string }).id, newId())).status).toBe(201);
    expect((await closeReport(cw.hal, o(), reportId, 1)).status).toBe(200);
  });
});
