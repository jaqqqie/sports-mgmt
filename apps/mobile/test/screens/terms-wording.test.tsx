/**
 * 058 A6: the version names the words that were agreed to (both sheets and the checkbox sentence). If this fails
 * because the wording changed, give it a new TERMS_VERSION and add that version's hash; never edit an old hash.
 */

import { createHash } from "node:crypto";
import { describe, expect, it } from "@jest/globals";
import { TERMS_VERSION } from "@sm/contracts";
import CreateAccount from "@/app/(auth)/create-account";
import { LEGAL_VERSION, legalDocs } from "@/ui/legalContent";
import { newApi, textOf } from "../_support";
import { renderApp } from "../render";

const WORDING: Record<string, string> = {
  "account.terms.placeholder.v1":
    "34c7c4302016ab7d8829a4ed15b01a1c37526cec836ee9c4785d33cc3fb5cda6",
};

describe("[058] A6 the wording and its version", () => {
  it("cannot change apart", async () => {
    const r = await renderApp(<CreateAccount />, { api: newApi({}, { signedIn: false }) });
    const row = r.byTestId("create-account-terms");
    const sentence = row.props.accessibilityLabel;
    // What is read on screen beside the box is a second copy of the sentence: it counts too.
    // The words sit beside the box, not inside it.
    const shown = row.parent ? textOf(row.parent) : "";
    // Guards the reader above: it found the sentence, not an empty string.
    expect(shown.length).toBeGreaterThan(sentence.length / 2);
    const hash = createHash("sha256")
      .update(JSON.stringify({ sentence, shown, legalDocs }))
      .digest("hex");
    expect(LEGAL_VERSION).toBe(TERMS_VERSION);
    expect(hash).toBe(WORDING[LEGAL_VERSION]);
  });
});
