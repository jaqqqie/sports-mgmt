import { describe, expect, it } from "vitest";
import { activityLines, activityText, possessive } from "../src/activity.js";

const jane = { kind: "adult", name: "Jane Doe", isMe: false } as const;
const ctx = { childName: "Sam" };

describe("activity rendering [FR-027]", () => {
  it("renders a name change with values", () => {
    const l = activityLines(
      {
        actor: jane,
        action: "child.updated",
        changes: [{ field: "firstName", before: "Sam", after: "Samuel" }],
      },
      ctx,
    );
    expect(l).toEqual(["Jane Doe changed first name from Sam to Samuel"]);
  });
  it("DOB change says only that it changed", () => {
    const l = activityLines(
      { actor: jane, action: "child.updated", changes: [{ field: "dateOfBirth", changed: true }] },
      ctx,
    );
    expect(l).toEqual(["Jane Doe changed Sam’s date of birth"]);
  });
  it("DOB values never appear even if the item carries them", () => {
    for (const field of ["dateOfBirth", "date_of_birth", "DateOfBirth"]) {
      const text = activityText(
        {
          actor: jane,
          action: "child.updated",
          changes: [{ field, before: "2016-04-02", after: "2016-05-03" }],
        },
        ctx,
      );
      expect(text).not.toMatch(/2016|04-02|05-03/);
      expect(text).toContain("date of birth");
    }
  });
  it("contact fields are never rendered", () => {
    const text = activityText(
      {
        actor: jane,
        action: "child.updated",
        changes: [
          { field: "phone", before: "+14155550123", after: "+14155550124" },
          { field: "email", before: "a@b.co", after: "c@d.co" },
        ],
      },
      ctx,
    );
    expect(text).not.toMatch(/\+1415|@/);
    expect(text).toBe("Jane Doe updated Sam’s details");
  });
  it("multiple changes give one line each", () => {
    const l = activityLines(
      {
        actor: { kind: "adult", name: "Jane Doe", isMe: true },
        action: "child.updated",
        changes: [
          { field: "lastName", before: "Doe", after: "Roe" },
          { field: "preferredName", before: null, after: "Sammy" },
          { field: "dateOfBirth", changed: true },
        ],
      },
      ctx,
    );
    expect(l).toEqual([
      "You changed last name from Doe to Roe",
      "You set preferred name to Sammy",
      "You changed Sam’s date of birth",
    ]);
  });
  it("clearing the preferred name", () => {
    const l = activityLines(
      {
        actor: jane,
        action: "child.updated",
        changes: [{ field: "preferredName", before: "Sammy", after: null }],
      },
      ctx,
    );
    expect(l[0]).toContain("removed preferred name");
  });
  it("guardian and invite events", () => {
    const subject = { name: "Bob Roe" };
    expect(activityText({ actor: jane, action: "invite.created", subject })).toBe(
      "Jane Doe invited Bob Roe to be a guardian",
    );
    expect(activityText({ actor: jane, action: "guardian.removed", subject })).toBe(
      "Jane Doe removed Bob Roe as a guardian",
    );
    expect(activityText({ actor: jane, action: "guardian.managing_handed_off", subject })).toBe(
      "Jane Doe made Bob Roe the managing guardian",
    );
    expect(activityText({ actor: jane, action: "invite.confirmed", subject })).toBe(
      "Bob Roe joined as a guardian",
    );
    expect(activityText({ actor: jane, action: "invite.confirmed" })).toBe("A new guardian joined");
    expect(activityText({ actor: jane, action: "invite.accepted" })).toBe(
      "Jane Doe accepted an invite",
    );
    expect(activityText({ actor: jane, action: "child.created" }, ctx)).toBe("Jane Doe added Sam");
  });
  it("system actor and unknown actions never throw", () => {
    expect(activityText({ actor: { kind: "system" }, action: "account.age_declined" })).toBe(
      "The app made a change",
    );
    expect(activityText({ actor: jane, action: "brand.new" })).toBe("Jane Doe made a change");
    expect(activityText({ actor: jane, action: "child.updated" }, {})).toBe(
      "Jane Doe updated the child’s details",
    );
  });
  it("possessive", () => {
    expect(possessive("Sam")).toBe("Sam’s");
    expect(possessive("James")).toBe("James’");
  });
});
