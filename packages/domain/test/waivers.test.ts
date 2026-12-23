/** 049: the words a signature was given under, what counts as a typed signature, and the Activity lines. */
import { describe, expect, it } from "vitest";
import { activityLines } from "../src/activity.js";
import { orgActivitySentence } from "../src/orgActivity.js";
import {
  ACCEPTED_WAIVER_VERSIONS,
  isFullName,
  WAIVER_WORDING_VERSION,
  waiverEquipmentWording,
  waiverSignWording,
} from "../src/waivers.js";

const words = (version: (typeof ACCEPTED_WAIVER_VERSIONS)[number]) =>
  waiverSignWording(
    { childFirstName: "<child>", seasonName: "<season>", orgName: "<club>" },
    version,
  );

describe("the words above the Sign button", () => {
  // Stored signatures name a version: this text is the record of what those families read. If this fails, add a version instead.
  it("version 1 is unchanged", () => {
    expect(words("waiver.sign.v1")).toBe(
      "By typing your name and tapping Sign, you sign this paper on screen instead of on paper, for <child> and <season>. We keep your name, the date and time, and the exact PDF you opened. If you want to sign on paper, ask <club> before you sign up.",
    );
  });
  it("the equipment promise is part of version 1", () => {
    expect(waiverEquipmentWording(25_000, "waiver.sign.v1")).toBe(
      "You agree to pay $250 if the equipment is not returned.",
    );
    expect(waiverEquipmentWording(25_000, "waiver.sign.v99")).toBeNull();
  });
  it("the API takes the version the app shows", () => {
    expect(ACCEPTED_WAIVER_VERSIONS).toContain(WAIVER_WORDING_VERSION);
  });
});

describe("a typed signature", () => {
  it.each(["Ana Diaz", "  Ana   Diaz ", "Ana de la Cruz", "李 小龙", "J. Smith"])(
    "takes %j",
    (name) => {
      expect(isFullName(name)).toBe(true);
    },
  );
  it.each([
    "",
    "   ",
    "Ana",
    " Ana ",
    ". .",
    "Ana 1",
    "\u200b \u200b",
    "Ana\u202e Diaz",
    `${"a".repeat(60)} ${"b".repeat(60)}`,
  ])("refuses %j", (n) => {
    expect(isFullName(n)).toBe(false);
  });
});

describe("Activity", () => {
  const actor = { kind: "adult", name: "Ana Diaz", isMe: false } as const;
  const registration = {
    orgName: "Chargers",
    seasonName: "Fall",
    childName: "Leo Diaz",
    teamName: null,
    divisionName: null,
    fromDivisionName: null,
    closeDate: null,
  };
  it.each(["registration.waivers_signed", "registration.waiver_opened"])(
    "%s has its line",
    (action) => {
      const family = activityLines({ actor, action, registration }, { childName: "Leo" }).join(" ");
      const club = orgActivitySentence({ actor, action, season: { name: "Fall" }, registration });
      for (const line of [family, club]) {
        expect(line).toContain("Leo");
        expect(line).not.toMatch(/made a change|removed/);
      }
    },
  );
  it("a changed waiver names the season", () => {
    const line = orgActivitySentence({
      actor,
      action: "season.waivers_changed",
      season: { name: "Fall" },
    });
    expect(line).toContain("Fall");
    expect(line).not.toMatch(/made a change/);
  });
});
