/**
 * `chatRooms` maps the database rows to the response. A fake `tx` answers the one query.
 */
import { describe, expect, it } from "vitest";
import type { Tx } from "../../src/db/pool.js";
import { chatRooms } from "../../src/db/queries/chat.js";

const row = (over: Record<string, unknown>) => ({
  team_id: "3f1c2a4e-5b6d-4e8f-9a0b-1c2d3e4f5a6b",
  team_name: "Navy",
  season_name: "Fall 2027",
  org_name: "Org",
  archived: false,
  muted: false,
  today: "2027-09-06",
  unread: 4,
  mention: true,
  last_at: new Date("2027-09-06T12:00:00Z"),
  last_local_date: "2027-09-06",
  last_local_time: "07:00",
  last_sender_name: "Luis Ortega",
  last_removed: false,
  last_preview: "Secret preview",
  ...over,
});
const tx = (rows: unknown[]) => (() => Promise.resolve(rows)) as unknown as Tx;

describe("chatRooms", () => {
  it("a normal row keeps its last post and counts", async () => {
    const out = await chatRooms(tx([row({})]));
    expect(out.active[0]).toMatchObject({ unread: 4, mention: true });
    expect(out.active[0]?.lastPost).toMatchObject({
      senderName: "Luis Ortega",
      preview: "Secret preview",
    });
  });
});
