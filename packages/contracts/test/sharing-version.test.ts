import { describe, expect, it } from "vitest";
import { RegisterRequest, SharingWordingVersion } from "../src/index.js";

// 037 (A4, Principle VII): every wording version an installed build still shows is accepted, and nothing else.

const body = {
  id: "11111111-1111-4111-8111-111111111111",
  code: "AbCdEfGhIjKlMnOpQrStUv",
  childId: "22222222-2222-4222-8222-222222222222",
  grade: "3",
  divisionId: null,
};

describe("RegisterRequest and the sharing wording version", () => {
  it.each(["registration.sharing.v1", "registration.sharing.v2", "registration.sharing.v3"])(
    "accepts %s, as sent",
    (v) => {
      expect(RegisterRequest.parse({ ...body, sharingWordingVersion: v })).toMatchObject({
        sharingWordingVersion: v,
      });
      expect(SharingWordingVersion.safeParse(v).success).toBe(true);
    },
  );
  it.each(["registration.sharing.v0", "registration.sharing.v4", "v2", "", undefined])(
    "refuses %s",
    (v) => {
      expect(RegisterRequest.safeParse({ ...body, sharingWordingVersion: v }).success).toBe(false);
    },
  );
});
