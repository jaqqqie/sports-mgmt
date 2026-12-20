/** Mailpit reads for the local stack's sign-in emails. Never logs an address, a code or a link. */
const baseUrl = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";

export interface SentEmail {
  subject: string;
  html: string;
}

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(new URL(path, baseUrl));
  if (!res.ok) throw new Error(`mailpit ${path.split("?")[0]} answered ${res.status}`);
  return (await res.json()) as T;
}

/** Every message to `address`, once at least `count` exist (or `timeoutMs` passes), in any order. */
export async function emailsTo(
  address: string,
  count = 1,
  timeoutMs = 10_000,
): Promise<SentEmail[]> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const found = await getJson<{ messages?: { ID: string }[] }>(
      `/api/v1/search?query=${encodeURIComponent(`to:${address}`)}`,
    );
    const ids = (found.messages ?? []).map((m) => m.ID);
    if (ids.length >= count || Date.now() > deadline) {
      return Promise.all(
        ids.map(async (id) => {
          const m = await getJson<{ Subject: string; HTML: string }>(`/api/v1/message/${id}`);
          return { subject: m.Subject, html: m.HTML };
        }),
      );
    }
    await new Promise((r) => setTimeout(r, 300));
  }
}

/** The shape a reader sees: the 6-digit code, every href, and any http(s) link in the body. */
export function readEmail(html: string): { codes: string[]; hrefs: string[]; webLinks: string[] } {
  const text = html.replace(/<[^>]*>/g, " ");
  return {
    codes: [...text.matchAll(/(?<![0-9])[0-9]{6}(?![0-9])/g)].map((m) => m[0]),
    hrefs: [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1] as string),
    webLinks: html.match(/https?:\/\/[^\s"'<>]+/g) ?? [],
  };
}
