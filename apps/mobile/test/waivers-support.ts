/** 049: the waiver endpoints over another fake API, and the papers the tests use. */
import type { RegistrationApi } from "./fake-api/registrations";

export const paper = (
  kind: string,
  n: number,
  over: Record<string, unknown> = {},
): Record<string, unknown> & { kind: string; fileId: string } => ({
  kind,
  fileId: `f0000000-0000-4000-8000-00000000000${n}`,
  name: `${kind}.pdf`,
  byteSize: 1000,
  childSigns: false,
  amountCents: null,
  ...over,
});

const bytes = () => new TextEncoder().encode("%PDF-1.4 test").buffer;
export const pdf = () => ({ ok: true, status: 200, arrayBuffer: async () => bytes() });
export const json = (status: number, body: unknown) => ({
  ok: status < 300,
  status,
  json: async () => body,
  text: async () => JSON.stringify(body),
});
export const refusal = (status: number, code: string, fields?: Record<string, string>) =>
  json(status, { error: { code, message: "fake", ...(fields ? { fields } : null) } });

export type Request = { method: string; path: string; init: Record<string, unknown> };
/** Answers what `route` claims; everything else goes to the fake underneath. */
export function intercept(api: unknown, route: (r: Request) => unknown): void {
  const impl = api as { handle(i: unknown, init?: Record<string, unknown>): Promise<unknown> };
  const inner = impl.handle.bind(impl);
  impl.handle = async (input, init = {}) => {
    const url = new URL(String(input));
    const answer = route({
      method: String(init.method ?? "GET"),
      path: `${url.pathname}${url.search}`,
      init,
    });
    return answer === undefined ? inner(input, init) : answer;
  };
}

/** POST /registration-links/waiver: every paper opens unless `answer` says otherwise. */
export function servePapers(api: RegistrationApi, answer: (fileId: string) => unknown = pdf) {
  const opened: string[] = [];
  intercept(api, (r) => {
    if (r.path !== "/v1/registration-links/waiver") return undefined;
    const { fileId } = JSON.parse(r.init.body as string) as { fileId: string };
    opened.push(fileId);
    return answer(fileId) ?? pdf();
  });
  return opened;
}
