import { ApiProblem } from "./errors.js";

/**
 * Files held in memory while they are sent (049). A rate limit counts requests, so a few slow readers could hold hundreds of
 * megabytes; this counts what is in flight, per person and for the process.
 */
export const DOWNLOADS_PER_PERSON = 3;
export const DOWNLOADS_AT_ONCE = 20;
/** 5 MB at about 0.35 Mbit/s: slower than that is cut off. */
export const DOWNLOAD_TIME_MS = 120_000;
const CHUNK = 64 * 1024;

export interface Downloads {
  /** Takes a place, loads the file and streams it; the place is free once it was sent, cancelled or timed out. */
  stream<T extends { bytes: Uint8Array }>(
    person: string,
    load: () => Promise<T>,
  ): Promise<{ file: T; body: ReadableStream<Uint8Array> }>;
}

export function createDownloads(
  opts: { perPerson?: number; atOnce?: number; timeMs?: number } = {},
): Downloads {
  const perPerson = opts.perPerson ?? DOWNLOADS_PER_PERSON;
  const atOnce = opts.atOnce ?? DOWNLOADS_AT_ONCE;
  const held = new Map<string, number>();
  let total = 0;

  function take(person: string): () => void {
    const mine = held.get(person) ?? 0;
    if (mine >= perPerson || total >= atOnce)
      throw new ApiProblem(429, "rate_limited", { headers: { "Retry-After": "5" } });
    held.set(person, mine + 1);
    total++;
    let free = false;
    return () => {
      if (free) return;
      free = true;
      total--;
      const left = (held.get(person) ?? 1) - 1;
      if (left > 0) held.set(person, left);
      else held.delete(person);
    };
  }

  return {
    async stream(person, load) {
      const release = take(person);
      try {
        const file = await load();
        let bytes: Uint8Array | null = file.bytes;
        let at = 0;
        let timer: ReturnType<typeof setTimeout>;
        const done = () => {
          clearTimeout(timer);
          bytes = null;
          release();
        };
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            timer = setTimeout(() => {
              done();
              controller.error(new Error("download timed out"));
            }, opts.timeMs ?? DOWNLOAD_TIME_MS);
            timer.unref();
          },
          pull(controller) {
            if (!bytes) return;
            controller.enqueue(bytes.slice(at, at + CHUNK));
            at += CHUNK;
            if (at < bytes.length) return;
            done();
            controller.close();
          },
          cancel: done,
        });
        return { file: { ...file, bytes: new Uint8Array() }, body };
      } catch (error) {
        release();
        throw error;
      }
    },
  };
}
