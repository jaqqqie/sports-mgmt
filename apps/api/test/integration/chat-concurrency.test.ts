// areas: chat
/**
 * [orchestrator, API-B finding] Concurrent sends: ten parallel sends by one adult to one room, distinct post ids. Every one is 201; the
 * sequence numbers are distinct and the room holds exactly those posts. A 500 here is a lock, deadlock or unmapped SQLSTATE.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type ChatWorld, chatWorld, guardianV2, latestPosts, send, staffV3 } from "./_chat-util.js";
import type { World } from "./_harness.js";
import { createWorld } from "./setup.js";

let w: World;
let cw: ChatWorld;
beforeAll(async () => {
  let t = Date.now();
  w = await createWorld({ limiterNow: () => (t += 1000) });
  cw = await chatWorld(w, "cc");
  // recipients with a phone each, so every send queues pushes and every kick runs the dispatcher while the next send commits
  await guardianV2(cw.tanya);
  await guardianV2(cw.rob);
  await staffV3(cw.kendra);
}, 300_000);
afterAll(async () => {
  await w.close();
});

describe("concurrent sends", () => {
  for (const round of [1, 2, 3, 4, 5]) {
    it(`round ${round}: ten parallel sends by one adult are all 201, with distinct cursors, none lost`, async () => {
      const texts = Array.from({ length: 10 }, (_, i) => `burst ${round}-${i}`);
      const results = await Promise.all(texts.map((t) => send(cw.luis, cw.navy, t)));
      expect(
        results.map((r) => r.status),
        JSON.stringify(results.filter((r) => r.status !== 201).map((r) => r.body)),
      ).toEqual(Array(10).fill(201));
      const seen = (await latestPosts(cw.luis, cw.navy, 100)).filter((p) =>
        p.text?.startsWith(`burst ${round}-`),
      );
      expect(seen.map((p) => p.text).sort()).toEqual([...texts].sort());
      expect(new Set(seen.map((p) => p.cursor)).size).toBe(10);
    });
  }
});
