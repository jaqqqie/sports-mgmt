// areas: notices
/**
 * [T097] A keyset cursor keeps microseconds. postgres.js sends a `::timestamptz` parameter through a JS `Date`, which cuts it to
 * milliseconds, so two rows inside one millisecond were lost (or repeated) across a page boundary; every cursor now goes back as
 * `::text::timestamptz`. Three notices created within the same millisecond, paged one at a time: each exactly once, newest first.
 * (The same cursor code serves the league, org and child activity and the season schedule; league-admin.test.ts's paging case was
 * flaky for this reason.)
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { World } from "./_harness.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await w.close();
});

describe("[T097] a cursor between two rows of the same millisecond", () => {
  it("notices: three rows 400 microseconds apart are paged one by one with none lost or repeated", async () => {
    const reader = await w.signIn("cur-micros");
    const stamps = ["10:00:00.000100", "10:00:00.000500", "10:00:00.000900"];
    const ids: string[] = [];
    for (const t of stamps) {
      const rows = await w.sql<{ id: string }>(
        `insert into app.notice (recipient_adult_id, kind, audience, created_at)
         values ($1::uuid, 'schedule_event_added', 'guardian', ('2026-01-01 ' || $2)::timestamptz) returning id`,
        [reader.userId, `${t}+00`],
      );
      ids.push((rows[0] as { id: string }).id);
    }
    const newestFirst = [...ids].reverse();
    const seen: string[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 5; page++) {
      const res: { status: number; body: { items: { id: string }[]; nextCursor: string | null } } =
        await reader.get("/v1/notices", {
          query: { limit: 1, ...(cursor === null ? {} : { cursor }) },
        });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      seen.push(...res.body.items.map((i) => i.id));
      cursor = res.body.nextCursor;
      if (cursor === null) break;
    }
    expect(seen).toEqual(newestFirst);
  });
});
