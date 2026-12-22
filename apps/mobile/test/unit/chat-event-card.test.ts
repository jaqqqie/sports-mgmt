/** 036 A1, A6: which second line a chat post's event card shows (first match wins), and what a screen reader hears. */
import { describe, expect, it } from "@jest/globals";
import type { ChatPostEvent } from "@sm/contracts";
import { cardLine, cardSpoken } from "@/features/chat/eventCard";
import { EV } from "../fake-api/schedules";

const event = (over: Partial<ChatPostEvent> = {}): ChatPostEvent => ({
  id: EV(1),
  kind: "practice",
  date: "2027-09-16",
  startTime: "18:00",
  endsAt: "2099-09-17T00:30:00Z",
  location: "Field 3",
  cancelled: false,
  ended: false,
  changed: false,
  cancel: null,
  ...over,
});
const cancelled = (afterPost: boolean, over: Partial<ChatPostEvent> = {}) =>
  event({
    cancelled: true,
    cancel: { reason: "lightning", reasonText: null, afterPost },
    ...over,
  });

describe("[036 A1] the card's second line, first match wins", () => {
  it("cancelled after the message: since cancelled, with the reason", () => {
    for (const e of [
      cancelled(true),
      cancelled(true, { ended: true }),
      cancelled(true, { changed: true }),
    ]) {
      expect(cardLine(e).state).toBe("cancelled");
      expect(cardLine(e).text).toMatch(/^since cancelled.*lightning/i);
    }
  });

  it("cancelled before it: cancelled, not 'since'", () => {
    for (const e of [
      cancelled(false),
      cancelled(false, { ended: true }),
      cancelled(false, { changed: true }),
    ]) {
      expect(cardLine(e).state).toBe("cancelled");
      expect(cardLine(e).text).toMatch(/^cancelled.*lightning/i);
    }
  });

  it("over comes before changed", () => {
    for (const e of [event({ ended: true }), event({ ended: true, changed: true })]) {
      expect(cardLine(e).state).toBe("ended");
      expect(cardLine(e).text).toMatch(/^ended.*Field 3/i);
    }
  });

  it("changed after the message: changed, with the place as it is now", () => {
    const line = cardLine(event({ changed: true, location: "Field 4" }));
    expect(line.state).toBe("changed");
    expect(line.text).toMatch(/^changed.*Field 4/i);
  });

  it("otherwise the place", () => {
    expect(cardLine(event())).toEqual({ state: "place", text: "Field 3" });
  });

  it("another reason is said in its own words", () => {
    const e = event({
      cancelled: true,
      cancel: { reason: "other", reasonText: "Gym floor wet", afterPost: true },
    });
    expect(cardLine(e).text).toContain("Gym floor wet");
  });
});

describe("[036 A6] a screen reader hears all of it", () => {
  it("kind, day, time and place", () => {
    const said = cardSpoken(event());
    for (const part of [/practice/i, /16/, /6:00/, /Field 3/]) expect(said).toMatch(part);
  });

  it("the status and its reason as well as the place", () => {
    const said = cardSpoken(cancelled(true));
    for (const part of [/since cancelled/i, /lightning/i, /Field 3/, /6:00/])
      expect(said).toMatch(part);
    expect(cardSpoken(event({ changed: true }))).toMatch(/changed/i);
    expect(cardSpoken(event({ ended: true }))).toMatch(/ended/i);
  });
});
