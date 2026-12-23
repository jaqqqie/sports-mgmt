import { describe, expect, it } from "vitest";
import {
  ACCEPTED_WAITLIST_VERSIONS,
  WAITLIST_SHARING_VERSION,
  waitlistSharingWording,
} from "../src/index.js";

describe("waitlist sharing wording (050)", () => {
  it("the current version is one the API accepts, and every accepted version names the club and child", () => {
    expect(ACCEPTED_WAITLIST_VERSIONS).toContain(WAITLIST_SHARING_VERSION);
    for (const v of ACCEPTED_WAITLIST_VERSIONS) {
      const text = waitlistSharingWording({ orgName: "Hawks", childFirstName: "Mia" }, v);
      expect(text).toContain("Hawks");
      expect(text).toContain("Mia");
    }
  });
});
