import { describe, expect, it } from "vitest";
import {
  chatListTime,
  chatNoticeSentence,
  chatTagLabel,
  daySeparator,
  groupPosts,
  initials,
  postA11yLabel,
  reactionA11yLabel,
  textSegments,
  typingLine,
} from "../src/chat.js";

// 012 (specs/012-team-chat T003; contracts/api.md "Wording"; spec FR-023, US1-4, US3-1..3, SC-007). The wording functions are pure and
// never use Intl or Date time-zone math (011's rule). The contract names the functions and the first parameters of some; the shapes
// below are this test's pinned reading, each field named as in contracts/api.md "ChatPost" / "ChatMention":
//   chatListTime(localDate, localTime, today)        daySeparator(localDate, today)
//   groupPosts(posts) -> [{ post, startsGroup }] in the same order (posts: { sender: { adultId }, at, localDate })
//   chatTagLabel({ place, tag })    initials(name)    typingLine(names[])
//   textSegments(text, mentions) -> [{ kind: "text" | "mention" | "link", text, adultId?, href? }] (the texts always join back to `text`)
//   postA11yLabel({ sender, localTime, text, removed, edited })    reactionA11yLabel({ emoji, count, mine })
//   chatNoticeSentence(kind, { orgName, teamName })
// Calendar facts: 2027-09-08 is a Wednesday, 2027-09-04 a Saturday, 2027-08-28 a Saturday (checked with a calendar).

const TODAY = "2027-09-08";

describe("chatListTime [contracts 'Wording': 4:12 PM, Yesterday, Sat, Aug 28, Aug 28, 2026]", () => {
  it("the same day shows the time", () => {
    expect(chatListTime("2027-09-08", "16:12", TODAY)).toBe("4:12 PM");
    expect(chatListTime("2027-09-08", "00:05", TODAY)).toBe("12:05 AM");
    expect(chatListTime("2027-09-08", "12:00", TODAY)).toBe("12:00 PM");
  });
  it("the day before is Yesterday, whatever the time", () => {
    expect(chatListTime("2027-09-07", "23:59", TODAY)).toBe("Yesterday");
    expect(chatListTime("2027-09-07", "00:00", TODAY)).toBe("Yesterday");
  });
  it("2 to 6 days before is the short weekday", () => {
    expect(chatListTime("2027-09-06", "09:00", TODAY)).toBe("Mon");
    expect(chatListTime("2027-09-05", "09:00", TODAY)).toBe("Sun");
    expect(chatListTime("2027-09-02", "09:00", TODAY)).toBe("Thu"); // 6 days
  });
  it("7 days before and older is the short date", () => {
    expect(chatListTime("2027-09-01", "09:00", TODAY)).toBe("Sep 1"); // 7 days
    expect(chatListTime("2027-08-28", "09:00", TODAY)).toBe("Aug 28");
  });
  it("another year carries the year", () => {
    expect(chatListTime("2026-08-28", "09:00", TODAY)).toBe("Aug 28, 2026");
    expect(chatListTime("2026-12-20", "09:00", "2027-01-03")).toBe("Dec 20, 2026");
  });
  it("counts days across a month end", () => {
    expect(chatListTime("2027-08-31", "09:00", "2027-09-01")).toBe("Yesterday");
    expect(chatListTime("2027-02-28", "09:00", "2027-03-01")).toBe("Yesterday");
  });
});

describe("daySeparator", () => {
  it("Today and Yesterday", () => {
    expect(daySeparator("2027-09-08", TODAY)).toBe("Today");
    expect(daySeparator("2027-09-07", TODAY)).toBe("Yesterday");
  });
  it("older days are 'Saturday, Sep 4'", () => {
    expect(daySeparator("2027-09-04", TODAY)).toBe("Saturday, Sep 4");
    expect(daySeparator("2027-08-28", TODAY)).toBe("Saturday, Aug 28");
  });
  it("another year adds the year", () => {
    expect(daySeparator("2026-09-04", TODAY)).toBe("Friday, Sep 4, 2026");
  });
});

describe("groupPosts [US1-4: same sender, under 5 minutes, nothing between]", () => {
  const luis = { adultId: "luis" };
  const kendra = { adultId: "kendra" };
  const p = (id: string, sender: { adultId: string }, at: string, localDate = "2027-09-08") => ({
    id,
    sender,
    at,
    localDate,
  });
  const starts = (posts: ReturnType<typeof p>[]) => groupPosts(posts).map((g) => g.startsGroup);

  it("the first post always starts a group", () => {
    expect(starts([p("a", luis, "2027-09-08T20:00:00.000Z")])).toEqual([true]);
  });
  it("4:59 later is the same group; exactly 5:00 later starts a new one", () => {
    expect(
      starts([p("a", luis, "2027-09-08T20:00:00.000Z"), p("b", luis, "2027-09-08T20:04:59.000Z")]),
    ).toEqual([true, false]);
    expect(
      starts([p("a", luis, "2027-09-08T20:00:00.000Z"), p("b", luis, "2027-09-08T20:05:00.000Z")]),
    ).toEqual([true, true]);
  });
  it("a different sender in between breaks the group, and the third post does not rejoin the first", () => {
    expect(
      starts([
        p("a", luis, "2027-09-08T20:00:00.000Z"),
        p("b", kendra, "2027-09-08T20:01:00.000Z"),
        p("c", luis, "2027-09-08T20:02:00.000Z"),
      ]),
    ).toEqual([true, true, true]);
  });
  it("the gap is measured from the previous post, so a chain of 4-minute gaps stays one group", () => {
    expect(
      starts([
        p("a", luis, "2027-09-08T20:00:00.000Z"),
        p("b", luis, "2027-09-08T20:04:00.000Z"),
        p("c", luis, "2027-09-08T20:08:00.000Z"),
      ]),
    ).toEqual([true, false, false]);
  });
  it("a day separator between breaks the group even under 5 minutes (local date changes)", () => {
    expect(
      starts([
        p("a", luis, "2027-09-09T03:59:00.000Z", "2027-09-08"),
        p("b", luis, "2027-09-09T04:01:00.000Z", "2027-09-09"),
      ]),
    ).toEqual([true, true]);
  });
  it("keeps the posts and their order", () => {
    const posts = [
      p("a", luis, "2027-09-08T20:00:00.000Z"),
      p("b", luis, "2027-09-08T20:01:00.000Z"),
    ];
    expect(groupPosts(posts).map((g) => g.post.id)).toEqual(["a", "b"]);
    expect(groupPosts([])).toEqual([]);
  });
});

describe("chatTagLabel [FR-023, research: family shows Parent]", () => {
  it("family with a null tag is Parent", () => {
    expect(chatTagLabel({ place: "family", tag: null })).toBe("Parent");
  });
  it("the others show their tag", () => {
    expect(chatTagLabel({ place: "team_staff", tag: "Head coach" })).toBe("Head coach");
    expect(chatTagLabel({ place: "team_staff", tag: "Coach" })).toBe("Coach");
    expect(chatTagLabel({ place: "org_moderator", tag: "Admin" })).toBe("Admin");
  });
});

describe("initials", () => {
  it("first and last initial, upper case", () => {
    expect(initials("Luis Ortega")).toBe("LO");
    expect(initials("kendra price")).toBe("KP");
    expect(initials("Mary Ann Smith")).toBe("MS");
  });
  it("one name gives one letter; extra spaces are ignored", () => {
    expect(initials("Cher")).toBe("C");
    expect(initials("  Luis   Ortega ")).toBe("LO");
  });
  it("counts an emoji or accented first letter as one character", () => {
    expect(initials("Élodie Roy")).toBe("ÉR");
  });
});

describe("typingLine [US3-3]", () => {
  it("one, two, three", () => {
    expect(typingLine(["Luis Ortega"])).toBe("Luis Ortega is typing…");
    expect(typingLine(["Luis Ortega", "Kendra Price"])).toBe(
      "Luis Ortega and Kendra Price are typing…",
    );
    expect(typingLine(["Luis Ortega", "Kendra Price", "Tanya Brooks"])).toBe(
      "3 people are typing…",
    );
  });
  it("more than three is counted", () => {
    expect(typingLine(["a b", "c d", "e f", "g h"])).toBe("4 people are typing…");
  });
});

describe("textSegments [FR-013, US3, spec Edge Cases: a mention of someone no longer in the room is plain text]", () => {
  const luis = { adultId: "id-luis", name: "Luis Ortega", snapshot: "Luis Ortega", inRoom: true };
  const kendra = {
    adultId: "id-kendra",
    name: "Kendra Price",
    snapshot: "Kendra Price",
    inRoom: true,
  };
  const joined = (segs: { text: string }[]) => segs.map((s) => s.text).join("");

  it("plain text is one text segment", () => {
    expect(textSegments("See you Thursday", [])).toEqual([
      { kind: "text", text: "See you Thursday" },
    ]);
  });
  it("a mention at the start", () => {
    const text = "@Luis Ortega can you confirm?";
    const segs = textSegments(text, [luis]);
    expect(segs[0]).toEqual({ kind: "mention", text: "@Luis Ortega", adultId: "id-luis" });
    expect(joined(segs)).toBe(text);
    expect(segs).toHaveLength(2);
    expect(segs[1]).toEqual({ kind: "text", text: " can you confirm?" });
  });
  it("two mentions", () => {
    const text = "Thanks @Luis Ortega and @Kendra Price!";
    const segs = textSegments(text, [luis, kendra]);
    expect(segs.filter((s) => s.kind === "mention").map((s) => s.adultId)).toEqual([
      "id-luis",
      "id-kendra",
    ]);
    expect(joined(segs)).toBe(text);
  });
  it("a mention shows the snapshot text as typed, even after a name change", () => {
    const renamed = { ...luis, name: "Luis Ortega-Diaz" };
    const segs = textSegments("@Luis Ortega hi", [renamed]);
    expect(segs[0]).toEqual({ kind: "mention", text: "@Luis Ortega", adultId: "id-luis" });
  });
  it("a link", () => {
    const text = "Map: https://example.com/field4 see you";
    const segs = textSegments(text, []);
    expect(segs.find((s) => s.kind === "link")).toEqual({
      kind: "link",
      text: "https://example.com/field4",
      href: "https://example.com/field4",
    });
    expect(joined(segs)).toBe(text);
  });
  it("only http and https are links", () => {
    const segs = textSegments("javascript:alert(1) and ftp://x.y", []);
    expect(segs.some((s) => s.kind === "link")).toBe(false);
  });
  it("inRoom: false is plain text, not a mention", () => {
    const gone = { ...luis, inRoom: false };
    const text = "@Luis Ortega can you confirm?";
    const segs = textSegments(text, [gone]);
    expect(segs.some((s) => s.kind === "mention")).toBe(false);
    expect(joined(segs)).toBe(text);
  });
  it("an @name with no matching mention entry stays text", () => {
    const segs = textSegments("@Someone Else hi", [luis]);
    expect(segs.some((s) => s.kind === "mention")).toBe(false);
  });
  it("a mention and a link together keep order", () => {
    const text = "@Luis Ortega see https://example.com";
    expect(textSegments(text, [luis]).map((s) => s.kind)).toEqual(["mention", "text", "link"]);
  });
});

describe("postA11yLabel [contracts 'Wording': <Name>, <tag>, <time>: <text>]", () => {
  const sender = { name: "Luis Ortega", place: "team_staff", tag: "Head coach" } as const;
  it("a plain post", () => {
    expect(
      postA11yLabel({
        sender,
        localTime: "16:12",
        text: "Field 4 tonight",
        removed: false,
        edited: false,
      }),
    ).toBe("Luis Ortega, Head coach, 4:12 PM: Field 4 tonight");
  });
  it("an edited post ends with ', edited'", () => {
    expect(
      postA11yLabel({
        sender,
        localTime: "16:12",
        text: "Field 4 tonight",
        removed: false,
        edited: true,
      }),
    ).toBe("Luis Ortega, Head coach, 4:12 PM: Field 4 tonight, edited");
  });
  it("a removed post reads 'Message removed', never the text", () => {
    expect(
      postA11yLabel({ sender, localTime: "16:12", text: null, removed: true, edited: false }),
    ).toBe("Luis Ortega, Head coach, 4:12 PM: Message removed");
  });
  it("a family sender is a Parent", () => {
    expect(
      postA11yLabel({
        sender: { name: "Tanya Brooks", place: "family", tag: null },
        localTime: "09:05",
        text: "Thanks",
        removed: false,
        edited: false,
      }),
    ).toBe("Tanya Brooks, Parent, 9:05 AM: Thanks");
  });
});

describe("reactionA11yLabel", () => {
  it("includes 'including you' when mine", () => {
    expect(reactionA11yLabel({ emoji: "thumbs_up", count: 3, mine: true })).toBe(
      "Thumbs up, 3, including you",
    );
  });
  it("not mine: no suffix", () => {
    expect(reactionA11yLabel({ emoji: "thumbs_up", count: 3, mine: false })).toBe("Thumbs up, 3");
  });
  it("names the six emojis", () => {
    const names = (["thumbs_up", "heart", "laugh", "wow", "sad", "pray"] as const).map((emoji) =>
      reactionA11yLabel({ emoji, count: 1, mine: false }),
    );
    expect(names).toEqual([
      "Thumbs up, 1",
      "Heart, 1",
      "Laughing, 1",
      "Surprised, 1",
      "Sad, 1",
      "Praying hands, 1",
    ]);
  });
});

describe("chatNoticeSentence [contracts 'Wording' Notices]", () => {
  const params = { orgName: "Chargers", teamName: "3rd–4th Navy" };
  it("a report reaches the admins", () => {
    expect(chatNoticeSentence("admin_chat_post_reported", params)).toBe(
      "A message in 3rd–4th Navy’s team chat was reported.",
    );
  });
  it("the three closed kinds name the org's admins", () => {
    for (const k of [
      "chat_report_closed",
      "staff_chat_report_closed",
      "admin_chat_report_closed",
    ] as const) {
      expect(chatNoticeSentence(k, params)).toBe(
        "Chargers’ admins looked at the message you reported.",
      );
    }
  });
});
