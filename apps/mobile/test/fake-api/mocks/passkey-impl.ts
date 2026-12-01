/**
 * Test double for `@/mfa/passkey/impl`. Tests register it with
 * `jest.mock("@/mfa/passkey/impl", () => require("../fake-api/mocks/passkey-impl"))` and steer it through `fakePasskey`.
 */
import type { PasskeyClient } from "@/mfa/passkey/types";
import { PasskeyError } from "@/mfa/passkey/types";

/** What the check screen reads (live binding); steer it with `fakePasskey.autoStart`. */
export let passkeyAutoStart = false;

export const fakePasskey = {
  supported: true,
  /** What the next create/get does, in order; empty = succeed. */
  queue: [] as Array<"ok" | "cancelled" | "failed">,
  get autoStart() {
    return passkeyAutoStart;
  },
  set autoStart(v: boolean) {
    passkeyAutoStart = v;
  },
  creates: [] as unknown[],
  gets: [] as unknown[],
  reset() {
    this.supported = true;
    this.queue.length = 0;
    passkeyAutoStart = false;
    this.creates.length = 0;
    this.gets.length = 0;
  },
};

const next = () => fakePasskey.queue.shift() ?? "ok";
const maybeFail = () => {
  const r = next();
  if (r === "cancelled") throw new PasskeyError("cancelled");
  if (r === "failed") throw new PasskeyError("failed");
};

export const passkeyClient: PasskeyClient = {
  async isSupported() {
    return fakePasskey.supported;
  },
  async create(options) {
    fakePasskey.creates.push(options);
    maybeFail();
    return {
      id: "Y3JlZA",
      rawId: "Y3JlZA",
      type: "public-key",
      response: { clientDataJSON: "Y2Q", attestationObject: "YXR0", transports: ["internal"] },
      clientExtensionResults: {},
      authenticatorAttachment: "platform",
    };
  },
  async get(options) {
    fakePasskey.gets.push(options);
    maybeFail();
    return {
      id: "Y3JlZA",
      rawId: "Y3JlZA",
      type: "public-key",
      response: {
        clientDataJSON: "Y2Q",
        authenticatorData: "YWQ",
        signature: "c2ln",
        userHandle: null,
      },
      clientExtensionResults: {},
      authenticatorAttachment: "platform",
    };
  },
};
