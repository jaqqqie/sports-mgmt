/** 049: how many files are held in memory at once, and that a place is always given back. */
import { describe, expect, it } from "vitest";
import { createDownloads } from "../../src/middleware/downloads.js";

const bytes = new Uint8Array(200_000).map((_, i) => i % 251);
const load = async () => ({ bytes });
const refused = { status: 429, code: "rate_limited" };

describe("downloads in flight", () => {
  it("sends the exact bytes, then frees the place", async () => {
    const d = createDownloads({ perPerson: 1 });
    for (let i = 0; i < 3; i++) {
      const { body } = await d.stream("a", load);
      expect(new Uint8Array(await new Response(body).arrayBuffer())).toEqual(bytes);
    }
  });

  it("refuses one more for a person, not for another, until one is cancelled", async () => {
    const d = createDownloads({ perPerson: 2 });
    const first = await d.stream("a", load);
    await d.stream("a", load);
    await expect(d.stream("a", load)).rejects.toMatchObject(refused);
    await d.stream("b", load);
    await first.body.cancel();
    await d.stream("a", load);
  });

  it("refuses everyone once the process is full", async () => {
    const d = createDownloads({ atOnce: 2 });
    await d.stream("a", load);
    await d.stream("b", load);
    await expect(d.stream("c", load)).rejects.toMatchObject(refused);
  });

  it("frees the place when loading fails, and when a reader is too slow", async () => {
    const d = createDownloads({ perPerson: 1, timeMs: 20 });
    const fail = async () => {
      throw new Error("no");
    };
    await expect(d.stream("a", fail)).rejects.toThrow("no");
    const { body } = await d.stream("a", load);
    await new Promise((r) => setTimeout(r, 60));
    await expect(new Response(body).arrayBuffer()).rejects.toThrow();
    await d.stream("a", load);
  });
});
