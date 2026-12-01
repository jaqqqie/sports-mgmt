/** [R10] The e2e software passkey: persisted in SecureStore, modes read from SecureStore, where the e2e link writes them, rpId/origin from the links host. */

import { describe, expect, it, jest } from "@jest/globals";
import { View } from "react-native";
import { SECURE_KEYS } from "@/auth/secure-storage";
import { passkeyAutoStart, passkeyClient } from "@/mfa/passkey/software";
import { createFakeDevice, renderApp } from "../render";

jest.mock("expo-crypto", () => ({
  randomUUID: () => require("node:crypto").randomUUID(),
  getRandomBytes: (n: number) => new Uint8Array(require("node:crypto").randomBytes(n)),
}));

const options = {
  rp: { id: "links.example.invalid", name: "Sports Mgmt" },
  user: { id: "dXNlcg", name: "alice", displayName: "Alice" },
  challenge: "Y2hhbGxlbmdl",
  pubKeyCredParams: [{ type: "public-key", alg: -7 }],
};

const clientData = (b64u: string) =>
  JSON.parse(atob(b64u.replace(/-/g, "+").replace(/_/g, "/"))) as Record<string, unknown>;

describe("[R10] software passkey", () => {
  it("creates a credential for the links host and keeps it in SecureStore", async () => {
    const device = createFakeDevice();
    await renderApp(<View />, { device });
    const cred = await passkeyClient.create(options);
    expect(cred.type).toBe("public-key");
    expect(clientData(cred.response.clientDataJSON)).toMatchObject({
      type: "webauthn.create",
      origin: "https://links.example.invalid",
    });
    expect(device.secureStore.get(SECURE_KEYS.e2eSoftPasskey)).toContain("credentialId");
  });

  it("signs an assertion with the stored credential", async () => {
    await renderApp(<View />);
    const created = await passkeyClient.create(options);
    const got = await passkeyClient.get({ challenge: "bmV4dA", rpId: "links.example.invalid" });
    expect(got.id).toBe(created.id);
    expect(clientData(got.response.clientDataJSON)).toMatchObject({ type: "webauthn.get" });
  });

  it("mode=unsupported hides passkeys; mode=supported brings them back", async () => {
    const device = createFakeDevice();
    await renderApp(<View />, { device });
    device.secureStore.set(SECURE_KEYS.e2ePasskeyMode, "unsupported");
    expect(await passkeyClient.isSupported()).toBe(false);
    await expect(passkeyClient.create(options)).rejects.toMatchObject({
      code: "not_supported",
    });
    device.secureStore.set(SECURE_KEYS.e2ePasskeyMode, "supported");
    expect(await passkeyClient.isSupported()).toBe(true);
  });

  it("mode=forget deletes the key (a new phone); a get then fails", async () => {
    const device = createFakeDevice();
    await renderApp(<View />, { device });
    await passkeyClient.create(options);
    (device as unknown as { deleteSecure(k: string): void }).deleteSecure(
      SECURE_KEYS.e2eSoftPasskey,
    ); // what the e2e link does
    expect(device.secureStore.get(SECURE_KEYS.e2eSoftPasskey)).toBeNull();
    await expect(
      passkeyClient.get({ challenge: "bmV4dA", rpId: "links.example.invalid" }),
    ).rejects.toMatchObject({ code: "failed" });
  });

  it("does not start the OS-style prompt by itself (the e2e flows tap the button)", () => {
    expect(passkeyAutoStart).toBe(false);
  });
});
