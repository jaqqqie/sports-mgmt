/** 047: text the database would refuse with an error that quotes it never gets that far. */
import { describe, expect, it } from "vitest";
import { SaveChildDetailsRequest } from "../src/api/details.js";

const save = (note: string) =>
  SaveChildDetailsRequest.safeParse({
    items: { health: { version: null, value: { nothing: false, note } } },
  }).success;

describe("SaveChildDetailsRequest", () => {
  it("takes line breaks and emoji, and refuses NUL and half characters", () => {
    expect(save("Peanuts.\nCarries an EpiPen \u{1F41D}")).toBe(true);
    expect(save("Peanuts\u0000")).toBe(false);
    expect(save("Peanuts\ud800")).toBe(false);
  });
});
