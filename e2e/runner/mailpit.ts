/**
 * Mailpit reads for the runner (research S1). `GET /api/v1/messages` lists newest first with `To[].Address`;
 * `GET /api/v1/message/{ID}` has `Text` and `HTML`. Nothing here logs an address, a code or a link.
 */

export interface MailpitOptions {
  baseUrl: string;
}

interface Summary {
  ID: string;
  To: { Address: string }[];
  Created: string;
}

export class Mailpit {
  constructor(private readonly opts: MailpitOptions) {}

  private async json<T>(path: string): Promise<T> {
    const res = await fetch(new URL(path, this.opts.baseUrl));
    if (!res.ok) throw new Error(`mailpit ${path.split("?")[0]} answered ${res.status}`);
    return (await res.json()) as T;
  }

  /** Messages for `address`, newest first. */
  async messagesFor(address: string): Promise<Summary[]> {
    const list = await this.json<{ messages: Summary[] }>("/api/v1/messages?limit=200");
    const want = address.toLowerCase();
    return list.messages.filter((m) => m.To.some((t) => t.Address.toLowerCase() === want));
  }

  /**
   * The newest message for `address`, once at least `count` messages exist for it (so "the NEWEST code" waits
   * for the second email). Returns the body parts.
   */
  async waitForMessage(
    address: string,
    count = 1,
    timeoutMs = 30_000,
  ): Promise<{ text: string; html: string }> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const msgs = await this.messagesFor(address);
      const newest = msgs[0];
      if (msgs.length >= count && newest) {
        const body = await this.json<{ Text?: string; HTML?: string }>(
          `/api/v1/message/${newest.ID}`,
        );
        return { text: body.Text ?? "", html: body.HTML ?? "" };
      }
      if (Date.now() > deadline) throw new Error("no sign-in email arrived in time");
      await new Promise((r) => setTimeout(r, 500));
    }
  }

  /** The 6-digit code in the newest email for `address`. */
  async code(address: string, count = 1): Promise<string> {
    const { text, html } = await this.waitForMessage(address, count);
    const m =
      /(?<![0-9])([0-9]{6})(?![0-9])/.exec(text) ?? /(?<![0-9])([0-9]{6})(?![0-9])/.exec(html);
    if (!m) throw new Error("the sign-in email holds no 6-digit code");
    return m[1] as string;
  }

  /** The magic link in the newest email: `sportsmgmt://auth/confirm#th=...` (the template emits the scheme form). */
  async magicLink(address: string, scheme: string, count = 1): Promise<string> {
    const { text, html } = await this.waitForMessage(address, count);
    const m = new RegExp(`${scheme}://auth/confirm#th=[0-9a-f]+`, "i").exec(`${html}\n${text}`);
    if (!m) throw new Error("the sign-in email holds no magic link");
    return m[0];
  }
}
