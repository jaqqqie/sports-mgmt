/** 058: the accept-terms request takes the current version of the terms and nothing else. */
import { describe, expect, it } from "vitest";
import { ACCEPTED_TERMS_VERSIONS, AcceptTermsRequest, TERMS_VERSION } from "../src/index.js";

describe("[058 A5] AcceptTermsRequest", () => {
  it("accepts the current version", () => {
    expect(AcceptTermsRequest.safeParse({ version: TERMS_VERSION }).success).toBe(true);
    expect(ACCEPTED_TERMS_VERSIONS).toContain(TERMS_VERSION);
  });

  it.each([{}, { version: "" }, { version: "account.terms.v99" }, { version: null }])(
    "refuses %j",
    (body) => {
      expect(AcceptTermsRequest.safeParse(body).success).toBe(false);
    },
  );
});
