// areas: kids, guardian-invites, guardians
/**
 * T037 children (FR-007..FR-010, FR-013, FR-020, FR-033, US1-5, US1-6). Tests-first: `./setup.js` and the routes do not exist yet.
 */
import {
  ActivityResponse,
  ChildDetail,
  ChildrenListResponse,
  CreateChildResponse,
} from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { World } from "./_harness.js";
import { expectError, isoDate, parsed, yearsAgo } from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await w.close();
});

describe("POST /v1/children [US1-5, FR-013]", () => {
  it("creates the child and makes the creator its managing guardian", async () => {
    const a = await w.signIn("kc-a");
    const res = await a.post("/v1/children", {
      firstName: "Sam",
      lastName: "Rivera",
      preferredName: "Sammy",
      dateOfBirth: yearsAgo(8),
      myRelationship: "mother",
    });
    const { child } = parsed(res, 201, CreateChildResponse);
    expect(child).toMatchObject({
      firstName: "Sam",
      lastName: "Rivera",
      preferredName: "Sammy",
      dateOfBirth: yearsAgo(8),
      myRole: "managing",
    });
    expect(child.guardians).toHaveLength(1);
    expect(child.guardians[0]).toMatchObject({
      adultId: a.userId,
      firstName: a.firstName,
      relationship: "mother",
      role: "managing",
      isMe: true,
    });
    expect(child.openInvites).toEqual([]);
    expect(child.limits).toEqual({ maxGuardiansAndInvites: 8, used: 1 });
    expect(child.can.invite).toBe(true);
    expect(child.can.leave).toBe(false); // sole guardian (US3-6)
    expect(child.can.handOff).toBe(false); // nobody to hand off to
  });

  it("[FR-033] the creator's relationship is optional: absent or null gives a null relationship", async () => {
    const a = await w.signIn("kc-rel");
    const c1 = parsed(
      await a.post("/v1/children", { firstName: "A", lastName: "B", dateOfBirth: yearsAgo(5) }),
      201,
      CreateChildResponse,
    );
    const c2 = parsed(
      await a.post("/v1/children", {
        firstName: "C",
        lastName: "D",
        dateOfBirth: yearsAgo(5),
        myRelationship: null,
      }),
      201,
      CreateChildResponse,
    );
    expect(c1.child.guardians[0]?.relationship).toBeNull();
    expect(c2.child.guardians[0]?.relationship).toBeNull();
    expect(c1.child.preferredName).toBeNull();
  });

  it("[FR-020] no phone or email of anyone appears in the child detail", async () => {
    const a = await w.signIn("kc-priv");
    const child = await w.createChild(a);
    const detail = (await a.get(`/v1/children/${child.id}`)).body;
    const text = JSON.stringify(detail);
    expect(text).not.toContain(a.email);
    expect(text).not.toContain(a.phone);
    expect(text).not.toMatch(/phone|email/i);
  });

  it("[FR-026, FR-009] writes one child.created entry; the DOB is only in the sensitive audit side", async () => {
    const a = await w.signIn("kc-audit");
    const child = await w.createChild(a, { dateOfBirth: yearsAgo(7, 3) });
    const rows = await w.sql<{ id: string; t: string }>(
      "select id::text, row_to_json(e)::text as t from audit.entry e where child_id = $1 and action = 'child.created'",
      [child.id],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.t).not.toContain(yearsAgo(7, 3));
    const sens = await w.sql(
      "select count(*)::int as n from audit.entry_sensitive where entry_id = $1 and after::text like $2",
      [rows[0]?.id, `%${yearsAgo(7, 3)}%`],
    );
    expect(sens[0]?.n).toBe(1);
  });

  it("[FR-008] the child belongs to no organization (no org column, FR-009 DOB lives in child_sensitive)", async () => {
    const a = await w.signIn("kc-noorg");
    const child = await w.createChild(a);
    const cols = await w.sql<{ column_name: string }>(
      "select column_name from information_schema.columns where table_schema = 'app' and table_name = 'child'",
    );
    expect(cols.map((c) => c.column_name)).not.toContain("org_id");
    const sens = await w.sql(
      "select count(*)::int as n from app.child_sensitive where child_id = $1",
      [child.id],
    );
    expect(sens[0]?.n).toBe(1);
  });
});

describe("date of birth [US1-6, FR-010, Changed-after-approval]", () => {
  it("refuses a date making the child 19 or older: 422 invalid_dob, fields.dateOfBirth too_old", async () => {
    const a = await w.signIn("kc-old");
    for (const dob of [yearsAgo(19), yearsAgo(25), "1990-01-01"]) {
      const res = await a.post("/v1/children", {
        firstName: "Old",
        lastName: "Er",
        dateOfBirth: dob,
      });
      expectError(res, 422, "invalid_dob");
      expect(
        (res.body as { error: { fields: Record<string, string> } }).error.fields.dateOfBirth,
      ).toBe("too_old");
    }
  });

  it("refuses a future date (today + 2) with fields.dateOfBirth future, accepts today and today + 1", async () => {
    const a = await w.signIn("kc-future");
    const res = await a.post("/v1/children", {
      firstName: "Fut",
      lastName: "Ure",
      dateOfBirth: isoDate(2),
    });
    expectError(res, 422, "invalid_dob");
    expect(
      (res.body as { error: { fields: Record<string, string> } }).error.fields.dateOfBirth,
    ).toBe("future");
    expect(
      (await a.post("/v1/children", { firstName: "Today", lastName: "T", dateOfBirth: isoDate(0) }))
        .status,
    ).toBe(201);
    expect(
      (
        await a.post("/v1/children", {
          firstName: "Tomorrow",
          lastName: "T",
          dateOfBirth: isoDate(1),
        })
      ).status,
    ).toBe(201);
  });

  it("accepts a child one day short of 19", async () => {
    const a = await w.signIn("kc-18");
    expect(
      (
        await a.post("/v1/children", {
          firstName: "Almost",
          lastName: "Nineteen",
          dateOfBirth: yearsAgo(19, 1),
        })
      ).status,
    ).toBe(201);
  });

  it("a refused save creates nothing", async () => {
    const a = await w.signIn("kc-none");
    await a.post("/v1/children", { firstName: "Nope", lastName: "Nope", dateOfBirth: isoDate(30) });
    const list = parsed(await a.get("/v1/children"), 200, ChildrenListResponse);
    expect(list.children).toEqual([]);
  });
});

describe("validation [FR-007]", () => {
  it("422 validation_failed with fields for blank or missing names and a malformed date", async () => {
    const a = await w.signIn("kc-val");
    for (const body of [
      { firstName: "  ", lastName: "L", dateOfBirth: yearsAgo(6) },
      { firstName: "F", dateOfBirth: yearsAgo(6) },
      { firstName: "F", lastName: "L", dateOfBirth: "04/02/2016" },
      { firstName: "F", lastName: "L", dateOfBirth: yearsAgo(6), myRelationship: "uncle" },
      { firstName: "x".repeat(101), lastName: "L", dateOfBirth: yearsAgo(6) },
    ]) {
      expectError(await a.post("/v1/children", body), 422, "validation_failed");
    }
  });

  it("401 without a token", async () => {
    const a = await w.signIn("kc-401");
    expectError(
      await a.post(
        "/v1/children",
        { firstName: "F", lastName: "L", dateOfBirth: yearsAgo(6) },
        { token: null },
      ),
      401,
      "unauthenticated",
    );
  });
});

describe("GET /v1/children [US1-5]", () => {
  it("lists only my children, sorted by first name then last name, with my role", async () => {
    const a = await w.signIn("kc-list");
    const other = await w.signIn("kc-list-other");
    await w.createChild(a, { firstName: "Zoe", lastName: "Alpha" });
    await w.createChild(a, { firstName: "Abe", lastName: "Zulu" });
    await w.createChild(a, { firstName: "Abe", lastName: "Alpha", preferredName: "Al" });
    await w.createChild(other, { firstName: "Hidden", lastName: "Child" });
    const list = parsed(await a.get("/v1/children"), 200, ChildrenListResponse);
    expect(list.children.map((c) => `${c.firstName} ${c.lastName}`)).toEqual([
      "Abe Alpha",
      "Abe Zulu",
      "Zoe Alpha",
    ]);
    expect(list.children.every((c) => c.myRole === "managing")).toBe(true);
    expect(list.children[0]?.preferredName).toBe("Al");
    expect(JSON.stringify(list)).not.toContain("Hidden");
  });

  it("[027] colorSlot is the child's rank by when it was added, whatever the name order; each adult counts their own children", async () => {
    const a = await w.signIn("kc-slot");
    const other = await w.signIn("kc-slot-other");
    await w.createChild(a, { firstName: "Zoe", lastName: "First" });
    await w.createChild(other, { firstName: "Other", lastName: "Kid" });
    await w.createChild(a, { firstName: "Abe", lastName: "Second" });
    const list = parsed(await a.get("/v1/children"), 200, ChildrenListResponse);
    const slotOf = (first: string) => list.children.find((c) => c.firstName === first)?.colorSlot;
    expect(slotOf("Zoe")).toBe(0);
    expect(slotOf("Abe")).toBe(1);
    const theirs = parsed(await other.get("/v1/children"), 200, ChildrenListResponse);
    expect(theirs.children[0]?.colorSlot).toBe(0);
  });

  it("is an empty list for an adult with no children", async () => {
    const a = await w.signIn("kc-empty");
    expect(parsed(await a.get("/v1/children"), 200, ChildrenListResponse).children).toEqual([]);
  });
});

describe("GET /v1/children/{id} [FR-028, SC-004]", () => {
  it("returns the detail to the guardian and 404 not_found to anyone else, identical to a child that does not exist", async () => {
    const a = await w.signIn("kc-get-a");
    const b = await w.signIn("kc-get-b");
    const child = await w.createChild(a);
    parsed(await a.get(`/v1/children/${child.id}`), 200, ChildDetail);
    const foreign = await b.get(`/v1/children/${child.id}`);
    const missing = await b.get("/v1/children/00000000-0000-4000-8000-000000000000");
    expectError(foreign, 404, "not_found");
    expect(foreign.body).toEqual(missing.body);
    expectError(await a.get(`/v1/children/${child.id}`, { token: null }), 401, "unauthenticated");
  });

  it("[FR-028] a stranger can neither read nor change another household's child by any child-scoped route", async () => {
    const a = await w.signIn("kc-iso-a");
    const b = await w.signIn("kc-iso-b");
    const child = await w.createChild(a);
    const id = child.id;
    for (const res of [
      await b.get(`/v1/children/${id}`),
      await b.patch(`/v1/children/${id}`, { firstName: "Hacked" }),
      await b.get(`/v1/children/${id}/activity`),
      await b.post(`/v1/children/${id}/invites`, {
        inviteeName: "X",
        relationship: "other",
        contact: { kind: "email", value: "x@example.test" },
      }),
      await b.post(`/v1/children/${id}/leave`),
    ]) {
      expectError(res, 404, "not_found");
    }
    expect(parsed(await a.get(`/v1/children/${id}`), 200, ChildDetail).firstName).toBe(
      child.firstName,
    );
  });
});

describe("child activity after creation [FR-027]", () => {
  it("shows child.created, with me as the actor", async () => {
    const a = await w.signIn("kc-act");
    const child = await w.createChild(a);
    const act = parsed(await a.get(`/v1/children/${child.id}/activity`), 200, ActivityResponse);
    expect(act.items.map((i) => i.action)).toContain("child.created");
    const created = act.items.find((i) => i.action === "child.created");
    expect(created?.actor).toMatchObject({ kind: "adult", isMe: true });
    expect(JSON.stringify(act)).not.toContain(child.dateOfBirth);
  });
});
