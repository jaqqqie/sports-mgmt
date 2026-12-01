import { createSoftAuthenticator, type SoftAuthenticatorStore } from "@sm/test-authenticator";
import { getRandomBytes } from "expo-crypto";
import { deleteSecure, getSecure, SECURE_KEYS, setSecure } from "@/auth/secure-storage";
import { getConfig } from "@/config";
import { type PasskeyClient, PasskeyError } from "./types";

/**
 * The e2e build's passkey (research R10): the algorithm is the real WebAuthn one, so the server verifies a real
 * signature, but there is no OS sheet. The key lives in SecureStore and models a passkey synced by the OS: sign-out
 * leaves it; the e2e link's `mode=forget` (a new phone) or a reinstall removes it. rpId and origin come from LINKS_HOST.
 */
const store: SoftAuthenticatorStore = {
  load: () => getSecure(SECURE_KEYS.e2eSoftPasskey),
  save: (value) => setSecure(SECURE_KEYS.e2eSoftPasskey, value),
  clear: () => deleteSecure(SECURE_KEYS.e2eSoftPasskey),
};

// A new instance per call: the credential is read from the store each time, so the e2e link's `mode=forget`
// (which deletes the stored key from outside this module) takes effect at once.
const soft = () =>
  createSoftAuthenticator({
    rpId: getConfig().linksHost,
    origin: `https://${getConfig().linksHost}`,
    store,
    randomBytes: getRandomBytes,
  });

/** `unsupported` is set by the e2e link through SecureStore (`e2ePasskeyMode`); absent means supported. */
const isUnsupported = async () => (await getSecure(SECURE_KEYS.e2ePasskeyMode)) === "unsupported";

export const passkeyClient: PasskeyClient = {
  async isSupported() {
    return !(await isUnsupported());
  },
  async create(options) {
    if (await isUnsupported()) throw new PasskeyError("not_supported");
    try {
      const { rp, ...rest } = options;
      return await soft().create({
        ...rest,
        rp: { name: rp.name, ...(rp.id !== undefined ? { id: rp.id } : null) },
      });
    } catch {
      throw new PasskeyError("failed");
    }
  },
  async get(options) {
    if (await isUnsupported()) throw new PasskeyError("not_supported");
    try {
      const { rpId, allowCredentials, ...rest } = options;
      return await soft().get({
        ...rest,
        ...(rpId !== undefined ? { rpId } : null),
        ...(allowCredentials !== undefined ? { allowCredentials } : null),
      });
    } catch {
      throw new PasskeyError("failed");
    }
  },
};

/** The e2e flows tap the passkey button themselves, so the check screen must not race them by starting the prompt. */
export const passkeyAutoStart = false;
