/** 058: the tick on create account, held in memory only for the address it was made for, and forgotten on clear. */
import { beforeEach, describe, expect, it } from "@jest/globals";
import { clearTermsAccepted, setTermsAccepted, termsAcceptedFor } from "@/onboarding/termsAccepted";

const EMAIL = "sarah.carter@example.test";
const VERSION = "account.terms.placeholder.v1";

describe("[058 A3] terms accepted", () => {
  beforeEach(() => clearTermsAccepted());

  it("gives the version back for the same address, whatever its capitals", () => {
    setTermsAccepted(EMAIL, VERSION);
    expect(termsAcceptedFor("Sarah.Carter@example.test")).toBe(VERSION);
  });

  it("gives nothing for another address or for no address", () => {
    setTermsAccepted(EMAIL, VERSION);
    expect(termsAcceptedFor("someone.else@example.test")).toBeNull();
    expect(termsAcceptedFor(null)).toBeNull();
  });

  it("gives nothing once cleared", () => {
    setTermsAccepted(EMAIL, VERSION);
    clearTermsAccepted();
    expect(termsAcceptedFor(EMAIL)).toBeNull();
  });
});
