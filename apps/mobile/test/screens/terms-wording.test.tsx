/**
 * 058 A6: the version names the words that were agreed to (both sheets and the checkbox sentence). If this fails
 * because the wording changed, give it a new TERMS_VERSION and add that version's hash; never edit an old hash.
 */

import { createHash } from "node:crypto";
import { describe, expect, it } from "@jest/globals";
import { TERMS_VERSION } from "@sm/contracts";
import CreateAccount from "@/app/(auth)/create-account";
import { LEGAL_VERSION, legalDocs } from "@/ui/legalContent";
import { newApi } from "../_support";
import { renderApp } from "../render";

const WORDING: Record<string, string> = {
  "account.terms.placeholder.v1":
    "2be9554037112ac4cf5a2878e4d4a78455e6dd4a024eba87890912021d361e58",
};

describe("[058] A6 the wording and its version", () => {
  it("cannot change apart", async () => {
    const r = await renderApp(<CreateAccount />, { api: newApi({}, { signedIn: false }) });
    const sentence = r.byTestId("create-account-terms").props.accessibilityLabel;
    const hash = createHash("sha256").update(JSON.stringify({ sentence, legalDocs })).digest("hex");
    expect(LEGAL_VERSION).toBe(TERMS_VERSION);
    expect(hash).toBe(WORDING[LEGAL_VERSION]);
  });
});
