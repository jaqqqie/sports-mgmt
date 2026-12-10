// areas: registration
/**
 * [US1-AS1, US3-AS5, US3-AS6] Opening and closing registration (spec FR-001, FR-002, FR-003, FR-010, FR-011, FR-020, SC-002; contracts/api.md
 * "Admin side" window routes, `SeasonRegistration`, "Errors").
 *
 * Each test makes its own org. Dates are relative to the org's today.
 */
import { SeasonDetail } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { World } from "./_harness.js";
import {
  CODE_RE,
  guardianWith,
  lookupPage,
  openRegistration,
  registerOk,
  regWorld,
  seasonAuditCount,
  windowUrl,
} from "./_registration-util.js";
import {
  addDivision,
  conflictBody,
  createSeason,
  expectError,
  newAdminOrg,
  orgActivityItems,
  orgToday,
  parsed,
  seasonDetail,
  shiftIso,
} from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await w.close();
});

const reg = (p: SeasonDetail) => p.registration as NonNullable<SeasonDetail["registration"]>;

describe("[FR-011, US1-AS1] the Registration card before and after opening", () => {
  it("before: not_opened, no link, no share line, no version; Open is offered, nothing else", async () => {
    const rw = await regWorld(w, "rw-before");
    const r = reg(await seasonDetail(rw.admin, rw.org.orgId, rw.seasonId));
    expect(r).toMatchObject({
      state: "not_opened",
      closedReason: null,
      closeDate: null,
      link: null,
      shareLine: null,
      registeredCount: 0,
      needsDivisionCount: 0,
      version: null,
      can: {
        open: true,
        close: false,
        changeCloseDate: false,
        share: false,
        seeRegistrations: false,
      },
    });
  });
  it("every Division row says how many are registered (0), for a holder of the read permission", async () => {
    const rw = await regWorld(w, "rw-count");
    const page = await seasonDetail(rw.admin, rw.org.orgId, rw.seasonId);
    expect(page.divisions.map((d) => d.registeredCount)).toEqual([0, 0, 0, 0]);
  });
  it("open: state open, version 1, a link and the share line of FR-003", async () => {
    const rw = await regWorld(w, "rw-open");
    const { page, link } = await openRegistration(rw);
    const r = reg(page);
    expect(r.state).toBe("open");
    expect(r.version).toBe(1);
    expect(r.closeDate).toBeNull();
    expect(r.shareLine).toBe(`Register for ${rw.org.orgName} ${rw.seasonName}`);
    expect(link).toMatch(/^[a-z]+:\/\/(?:[^/]+\/)?r#c=[A-Za-z0-9_-]{22}$/);
    expect(r.can).toMatchObject({
      open: false,
      close: true,
      changeCloseDate: true,
      share: true,
      seeRegistrations: true,
    });
    expect(r.updatedBy).not.toBeNull();
  });
  it("the code is unguessable and not the season's id (FR-003)", async () => {
    const a = await regWorld(w, "rw-code-a");
    const b = await regWorld(w, "rw-code-b");
    const ca = (await openRegistration(a)).code;
    const cb = (await openRegistration(b)).code;
    expect(ca).toMatch(CODE_RE);
    expect(cb).toMatch(CODE_RE);
    expect(ca).not.toBe(cb);
    expect(a.seasonId.replaceAll("-", "")).not.toContain(ca);
  });
  it("open with a close date: the card says it", async () => {
    const rw = await regWorld(w, "rw-closedate");
    const closeDate = shiftIso(rw.today, 30);
    const { page } = await openRegistration(rw, { closeDate });
    expect(reg(page).closeDate).toBe(closeDate);
  });
});

describe("[FR-001, FR-002] what cannot be opened", () => {
  it("a season with no division: 409 no_divisions ('Add a division first')", async () => {
    const rw = await regWorld(w, "rw-nodiv", { divisions: false });
    const res = await rw.admin.post(`${windowUrl(rw.org.orgId, rw.seasonId)}/open`, {
      expectedVersion: null,
      closeDate: null,
    });
    expectError(res, 409, "no_divisions");
    const r = reg(await seasonDetail(rw.admin, rw.org.orgId, rw.seasonId));
    expect(r.can.open).toBe(false);
    expect(r.state).toBe("not_opened");
  });
  it("a season that has ended: 409 season_ended", async () => {
    const { org, admin } = await newAdminOrg(w, "rw-ended");
    const today = await orgToday(admin, org.orgId);
    const s = await createSeason(admin, org.orgId, {
      name: "Old",
      startDate: shiftIso(today, -60),
      endDate: shiftIso(today, -1),
      ageAsOf: shiftIso(today, -30),
    });
    await addDivision(admin, org.orgId, s.id, {
      name: "Only",
      basis: "grade",
      rangeFrom: 3,
      rangeTo: 4,
      weightLimitLb: 100,
    });
    expectError(
      await admin.post(`${windowUrl(org.orgId, s.id)}/open`, {
        expectedVersion: null,
        closeDate: null,
      }),
      409,
      "season_ended",
    );
    expect(reg(await seasonDetail(admin, org.orgId, s.id)).can.open).toBe(false);
  });
  it("an archived season: 409 season_archived", async () => {
    const rw = await regWorld(w, "rw-archived");
    const v = (await seasonDetail(rw.admin, rw.org.orgId, rw.seasonId)).version;
    parsed(
      await rw.admin.post(`/v1/admin/orgs/${rw.org.orgId}/seasons/${rw.seasonId}/archive`, {
        expectedVersion: v,
      }),
      200,
      SeasonDetail,
    );
    expectError(
      await rw.admin.post(`${windowUrl(rw.org.orgId, rw.seasonId)}/open`, {
        expectedVersion: null,
        closeDate: null,
      }),
      409,
      "season_archived",
    );
  });
  it("a close date before today or after the season's end: 422 fields.closeDate; on the end date: accepted", async () => {
    const rw = await regWorld(w, "rw-baddate");
    for (const closeDate of [shiftIso(rw.today, -1), shiftIso(rw.endDate, 1)]) {
      const res = await rw.admin.post(`${windowUrl(rw.org.orgId, rw.seasonId)}/open`, {
        expectedVersion: null,
        closeDate,
      });
      expect(res.status).toBe(422);
      expect((res.body as { error: { fields: Record<string, string> } }).error.fields).toEqual({
        closeDate: "invalid",
      });
    }
    expect(reg(await seasonDetail(rw.admin, rw.org.orgId, rw.seasonId)).state).toBe("not_opened");
    const { page } = await openRegistration(rw, { closeDate: rw.endDate });
    expect(reg(page).closeDate).toBe(rw.endDate);
  });
  it("opening an open registration: 422 fields.state already_open", async () => {
    const rw = await regWorld(w, "rw-twice");
    await openRegistration(rw);
    const res = await rw.admin.post(`${windowUrl(rw.org.orgId, rw.seasonId)}/open`, {
      expectedVersion: 1,
      closeDate: null,
    });
    expect(res.status).toBe(422);
    expect((res.body as { error: { fields: Record<string, string> } }).error.fields).toEqual({
      state: "already_open",
    });
  });
});

describe("[FR-001, US3-AS5] closing, reopening and the same link", () => {
  it("close: state closed, reason admin, version 2; reopening keeps the same code and gives version 3", async () => {
    const rw = await regWorld(w, "rw-reopen");
    const first = await openRegistration(rw);
    const closed = parsed(
      await rw.admin.post(`${windowUrl(rw.org.orgId, rw.seasonId)}/close`, { expectedVersion: 1 }),
      200,
      SeasonDetail,
    );
    expect(reg(closed)).toMatchObject({
      state: "closed",
      closedReason: "admin",
      version: 2,
      can: { open: true, close: false, share: false },
    });
    expect(reg(closed).link, "the link stays on the card of a closed registration").not.toBeNull();
    const again = await openRegistration(rw, { expectedVersion: 2 });
    expect(again.code).toBe(first.code);
    expect(reg(again.page)).toMatchObject({ state: "open", version: 3, closedReason: null });
  });
  it("closing a closed registration is a no-op: no new version, no new audit entry", async () => {
    const rw = await regWorld(w, "rw-closeclose");
    await openRegistration(rw);
    await rw.admin.post(`${windowUrl(rw.org.orgId, rw.seasonId)}/close`, { expectedVersion: 1 });
    const before = await seasonAuditCount(w, rw.seasonId, "registration_window.closed");
    const res = await rw.admin.post(`${windowUrl(rw.org.orgId, rw.seasonId)}/close`, {
      expectedVersion: 2,
    });
    expect(reg(parsed(res, 200, SeasonDetail)).version).toBe(2);
    expect(await seasonAuditCount(w, rw.seasonId, "registration_window.closed")).toBe(before);
  });
  it("the link page follows: open, then 'closed' with the names only, then open again with the same code", async () => {
    const rw = await regWorld(w, "rw-linkpage");
    const { code } = await openRegistration(rw);
    const g = await guardianWith(w, "rw-linkpage-g");
    expect((await lookupPage(g.actor, code)).state).toBe("open");
    await rw.admin.post(`${windowUrl(rw.org.orgId, rw.seasonId)}/close`, { expectedVersion: 1 });
    expect(await lookupPage(g.actor, code)).toEqual({
      state: "closed",
      orgName: rw.org.orgName,
      seasonName: rw.seasonName,
    });
    await openRegistration(rw, { expectedVersion: 2 });
    expect((await lookupPage(g.actor, code)).state).toBe("open");
  });
  it("[FR-002] 'The close date passed': computed, not stored: card says closed with reason close_date", async () => {
    const rw = await regWorld(w, "rw-datepassed");
    await openRegistration(rw, { closeDate: shiftIso(rw.today, 5) });
    await w.sql(
      "update app.registration_window set close_date = $2::date where season_id = $1::uuid",
      [rw.seasonId, shiftIso(rw.today, -1)],
    );
    const r = reg(await seasonDetail(rw.admin, rw.org.orgId, rw.seasonId));
    expect(r).toMatchObject({
      state: "closed",
      closedReason: "close_date",
      can: { open: true, close: false },
    });
  });
  it("[FR-002] on the close date itself it is still open (the end of that day, America/Chicago)", async () => {
    const rw = await regWorld(w, "rw-lastday");
    await openRegistration(rw, { closeDate: shiftIso(rw.today, 5) });
    await w.sql(
      "update app.registration_window set close_date = $2::date where season_id = $1::uuid",
      [rw.seasonId, rw.today],
    );
    expect(reg(await seasonDetail(rw.admin, rw.org.orgId, rw.seasonId)).state).toBe("open");
  });
  it("[FR-002] the season has ended: state closed, reason season_ended, can.open false", async () => {
    const rw = await regWorld(w, "rw-seasonended");
    await openRegistration(rw);
    await w.sql(
      "update app.season set start_date = $2::date, end_date = $3::date where id = $1::uuid",
      [rw.seasonId, shiftIso(rw.today, -20), shiftIso(rw.today, -1)],
    );
    const r = reg(await seasonDetail(rw.admin, rw.org.orgId, rw.seasonId));
    expect(r).toMatchObject({
      state: "closed",
      closedReason: "season_ended",
      can: { open: false, close: false },
    });
  });
  it("[FR-002, Plan gate Q4] archiving closes it for good (season_archived); restoring leaves it closed until an admin opens it", async () => {
    const rw = await regWorld(w, "rw-archive");
    const { code } = await openRegistration(rw);
    const sUrl = `/v1/admin/orgs/${rw.org.orgId}/seasons/${rw.seasonId}`;
    let v = (await seasonDetail(rw.admin, rw.org.orgId, rw.seasonId)).version;
    const archived = parsed(
      await rw.admin.post(`${sUrl}/archive`, { expectedVersion: v }),
      200,
      SeasonDetail,
    );
    expect(reg(archived)).toMatchObject({
      state: "closed",
      closedReason: "season_archived",
      can: { open: false },
    });
    const g = await guardianWith(w, "rw-archive-g");
    expect((await lookupPage(g.actor, code)).state).toBe("not_open");
    v = archived.version;
    const restored = parsed(
      await rw.admin.post(`${sUrl}/restore`, { expectedVersion: v }),
      200,
      SeasonDetail,
    );
    expect(reg(restored).state).toBe("closed");
    expect(reg(restored).closedReason).toBeNull();
    expect(reg(restored).can.open).toBe(true);
    expect((await lookupPage(g.actor, code)).state).toBe("closed");
  });
});

describe("[US3-AS6, FR-020] the close date", () => {
  it("change, then remove: each is saved, version-checked and audited once; the same date again writes nothing", async () => {
    const rw = await regWorld(w, "rw-datechange");
    await openRegistration(rw, { closeDate: shiftIso(rw.today, 10) });
    const url = `${windowUrl(rw.org.orgId, rw.seasonId)}/close-date`;
    const before = await seasonAuditCount(w, rw.seasonId, "registration_window.close_date_changed");
    const next = shiftIso(rw.today, 20);
    const p2 = parsed(
      await rw.admin.post(url, { expectedVersion: 1, closeDate: next }),
      200,
      SeasonDetail,
    );
    expect(reg(p2)).toMatchObject({ closeDate: next, version: 2 });
    const p3 = parsed(
      await rw.admin.post(url, { expectedVersion: 2, closeDate: null }),
      200,
      SeasonDetail,
    );
    expect(reg(p3)).toMatchObject({ closeDate: null, version: 3 });
    expect(await seasonAuditCount(w, rw.seasonId, "registration_window.close_date_changed")).toBe(
      before + 2,
    );
    const same = parsed(
      await rw.admin.post(url, { expectedVersion: 3, closeDate: null }),
      200,
      SeasonDetail,
    );
    expect(reg(same).version).toBe(3);
    expect(await seasonAuditCount(w, rw.seasonId, "registration_window.close_date_changed")).toBe(
      before + 2,
    );
  });
  it("a date before today or after the end: 422 fields.closeDate; a closed registration: 409 registration_closed", async () => {
    const rw = await regWorld(w, "rw-datebad");
    await openRegistration(rw);
    const url = `${windowUrl(rw.org.orgId, rw.seasonId)}/close-date`;
    for (const closeDate of [shiftIso(rw.today, -1), shiftIso(rw.endDate, 1)]) {
      const res = await rw.admin.post(url, { expectedVersion: 1, closeDate });
      expect(res.status).toBe(422);
      expect((res.body as { error: { fields: Record<string, string> } }).error.fields).toEqual({
        closeDate: "invalid",
      });
    }
    await rw.admin.post(`${windowUrl(rw.org.orgId, rw.seasonId)}/close`, { expectedVersion: 1 });
    expectError(
      await rw.admin.post(url, { expectedVersion: 2, closeDate: shiftIso(rw.today, 3) }),
      409,
      "registration_closed",
    );
  });
  it("the card shows it and the link page carries it", async () => {
    const rw = await regWorld(w, "rw-datepage");
    const closeDate = shiftIso(rw.today, 12);
    const { code } = await openRegistration(rw, { closeDate });
    const g = await guardianWith(w, "rw-datepage-g");
    const page = await lookupPage(g.actor, code);
    expect(page.state === "open" && page.closeDate).toBe(closeDate);
  });
});

describe("[ADR 0014, US2-AS6] two admins: the second to save is told, and nothing is overwritten", () => {
  it("a stale version on open, close and close-date: 409 edit_conflict with conflict.current = the SeasonDetail", async () => {
    const rw = await regWorld(w, "rw-conflict");
    await openRegistration(rw);
    const close = await rw.admin.post(`${windowUrl(rw.org.orgId, rw.seasonId)}/close`, {
      expectedVersion: 7,
    });
    expectError(close, 409, "edit_conflict");
    const c = conflictBody(close.body);
    expect(c?.current && SeasonDetail.safeParse(c.current).success).toBe(true);
    const date = await rw.admin.post(`${windowUrl(rw.org.orgId, rw.seasonId)}/close-date`, {
      expectedVersion: 7,
      closeDate: null,
    });
    expectError(date, 409, "edit_conflict");
    expect(reg(await seasonDetail(rw.admin, rw.org.orgId, rw.seasonId)).state).toBe("open");
  });
  it("'I saw no window' while one exists is a conflict; a version while none exists is too", async () => {
    const rw = await regWorld(w, "rw-conflict2");
    expectError(
      await rw.admin.post(`${windowUrl(rw.org.orgId, rw.seasonId)}/open`, {
        expectedVersion: 1,
        closeDate: null,
      }),
      409,
      "edit_conflict",
    );
    await openRegistration(rw);
    await rw.admin.post(`${windowUrl(rw.org.orgId, rw.seasonId)}/close`, { expectedVersion: 1 });
    expectError(
      await rw.admin.post(`${windowUrl(rw.org.orgId, rw.seasonId)}/open`, {
        expectedVersion: null,
        closeDate: null,
      }),
      409,
      "edit_conflict",
    );
  });
});

describe("[FR-020, SC-005] one audit entry per change, and the org's activity says it", () => {
  it("opening, changing the date and closing: three entries, three sentences in the org's activity", async () => {
    const rw = await regWorld(w, "rw-audit");
    const closeDate = shiftIso(rw.today, 10);
    await openRegistration(rw, { closeDate });
    await rw.admin.post(`${windowUrl(rw.org.orgId, rw.seasonId)}/close-date`, {
      expectedVersion: 1,
      closeDate: shiftIso(rw.today, 11),
    });
    await rw.admin.post(`${windowUrl(rw.org.orgId, rw.seasonId)}/close`, { expectedVersion: 2 });
    expect(await seasonAuditCount(w, rw.seasonId, "registration_window.opened")).toBe(1);
    expect(await seasonAuditCount(w, rw.seasonId, "registration_window.close_date_changed")).toBe(
      1,
    );
    expect(await seasonAuditCount(w, rw.seasonId, "registration_window.closed")).toBe(1);
    const items = await orgActivityItems(rw.admin, rw.org.orgId);
    const actions = items.map((i) => i.action);
    for (const a of [
      "registration_window.opened",
      "registration_window.close_date_changed",
      "registration_window.closed",
    ])
      expect(actions).toContain(a);
    const opened = items.find((i) => i.action === "registration_window.opened");
    expect(opened?.registration?.closeDate).toBe(closeDate);
  });
  it("a refused open writes nothing", async () => {
    const rw = await regWorld(w, "rw-auditno", { divisions: false });
    expectError(
      await rw.admin.post(`${windowUrl(rw.org.orgId, rw.seasonId)}/open`, {
        expectedVersion: null,
        closeDate: null,
      }),
      409,
      "no_divisions",
    );
    expect(await seasonAuditCount(w, rw.seasonId, "registration_window.opened")).toBe(0);
  });
});

describe("[FR-011] counts on the card and on the division rows", () => {
  it("registered and needs-a-division counts, and 'N registered' per division", async () => {
    const rw = await regWorld(w, "rw-counts");
    const { code } = await openRegistration(rw);
    const a = await guardianWith(w, "rw-counts-a", { firstName: "Leo" });
    const b = await guardianWith(w, "rw-counts-b", { firstName: "Mia" });
    await registerOk(a.actor, code, a.child.id, {
      grade: "3",
      divisionId: rw.division["3rd-4th"] as string,
    });
    await registerOk(b.actor, code, b.child.id, { grade: "7", divisionId: null });
    const page = await seasonDetail(rw.admin, rw.org.orgId, rw.seasonId);
    expect(reg(page)).toMatchObject({
      registeredCount: 2,
      needsDivisionCount: 1,
      can: { seeRegistrations: true },
    });
    const counts = Object.fromEntries(page.divisions.map((d) => [d.name, d.registeredCount]));
    expect(counts).toEqual({ "K-2nd": 0, "3rd-4th": 1, "5th": 0, "6th": 0 });
  });
});
