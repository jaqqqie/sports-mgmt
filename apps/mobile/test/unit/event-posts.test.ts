/** [031 A1, A2] The tag above the composer ("About Thursday's practice") and the "See all N in the chat" rule. Pure functions only. */
import { describe, expect, it } from "@jest/globals";
import { isEventGoneRefusal } from "@/features/chat/errors";
import { eventTagLabel } from "@/features/chat/eventTag";
import { seeAllLabel } from "@/features/schedules/eventPosts";

// 2027-09-16 is a Thursday, 2027-09-18 a Saturday
const TODAY = "2027-09-13";

describe("eventTagLabel", () => {
  it("names the weekday and the kind of a practice", () => {
    expect(eventTagLabel({ kind: "practice", date: "2027-09-16" }, TODAY)).toBe(
      "About Thursday's practice",
    );
  });
  it("names the weekday and the kind of a game", () => {
    expect(eventTagLabel({ kind: "game", date: "2027-09-18", opponent: null }, TODAY)).toBe(
      "About Saturday's game",
    );
  });
  it("starts with 'About' whatever the date is (a past or a far event)", () => {
    expect(
      eventTagLabel({ kind: "practice", date: "2027-09-02" }, TODAY).startsWith("About "),
    ).toBe(true);
    expect(
      eventTagLabel({ kind: "practice", date: "2027-12-30" }, TODAY).startsWith("About "),
    ).toBe(true);
  });
});

describe("seeAllLabel", () => {
  it("is null when everything is shown", () => {
    expect(seeAllLabel(3, 3)).toBeNull();
    expect(seeAllLabel(2, 2)).toBeNull();
    expect(seeAllLabel(0, 0)).toBeNull();
  });
  it("is null when the total is below what is shown", () => {
    expect(seeAllLabel(3, 1)).toBeNull();
  });
  it("counts all posts when there are more than shown", () => {
    expect(seeAllLabel(3, 4)).toBe("See all 4 in the chat");
    expect(seeAllLabel(3, 12)).toBe("See all 12 in the chat");
  });
});

describe("isEventGoneRefusal", () => {
  it("is true only for a 422 validation_failed about eventId", () => {
    expect(isEventGoneRefusal({ code: "validation_failed", fields: { eventId: "invalid" } })).toBe(
      true,
    );
  });
  it("is false for other refusals, so the tag is restored with the text", () => {
    expect(isEventGoneRefusal({ code: "validation_failed", fields: { text: "too_long" } })).toBe(
      false,
    );
    expect(isEventGoneRefusal({ code: "season_archived" })).toBe(false);
    expect(isEventGoneRefusal(null)).toBe(false);
  });
});
