/** 055: the create-account values held for profile setup: only for the address they were typed with, and forgotten on clear. */
import { beforeEach, describe, expect, it } from "@jest/globals";
import { accountDraftFor, clearAccountDraft, setAccountDraft } from "@/onboarding/accountDraft";

const values = { firstName: "Sarah", lastName: "Carter", phone: "(512) 555-0194" };

describe("account draft", () => {
  beforeEach(() => clearAccountDraft());

  it("gives back what was typed for the same address, whatever its capitals", () => {
    setAccountDraft("sarah.carter@example.test", values);
    expect(accountDraftFor("Sarah.Carter@example.test")).toEqual(values);
  });

  it("gives nothing for another address or for no address", () => {
    setAccountDraft("sarah.carter@example.test", values);
    expect(accountDraftFor("someone.else@example.test")).toBeNull();
    expect(accountDraftFor(null)).toBeNull();
  });

  it("gives nothing once cleared", () => {
    setAccountDraft("sarah.carter@example.test", values);
    clearAccountDraft();
    expect(accountDraftFor("sarah.carter@example.test")).toBeNull();
  });
});
