import { describe, expect, it } from "vitest";
import {
  isRelationship,
  parseOptionalRelationship,
  RELATIONSHIPS,
  relationshipLabel,
  relationshipOptions,
} from "../src/relationship.js";

describe("relationship [FR-015] [FR-033]", () => {
  it("has the FR-015 list in order", () => {
    expect(RELATIONSHIPS).toEqual([
      "mother",
      "father",
      "parent",
      "step_parent",
      "grandparent",
      "legal_guardian",
      "other",
    ]);
    expect(relationshipOptions().map((o) => o.label)).toEqual([
      "Mother",
      "Father",
      "Parent",
      "Step-parent",
      "Grandparent",
      "Legal guardian",
      "Other",
    ]);
  });
  it('blank creator relationship shows "Guardian" [FR-033]', () => {
    for (const v of [null, undefined, "", "  "]) expect(relationshipLabel(v)).toBe("Guardian");
    expect(relationshipLabel("mother")).toBe("Mother");
  });
  it("parseOptionalRelationship: blank is null, valid passes, junk fails", () => {
    expect(parseOptionalRelationship(null)).toEqual({ ok: true, value: null });
    expect(parseOptionalRelationship(" ")).toEqual({ ok: true, value: null });
    expect(parseOptionalRelationship("father")).toEqual({ ok: true, value: "father" });
    expect(parseOptionalRelationship("aunt")).toEqual({ ok: false });
  });
  it("isRelationship", () => {
    expect(isRelationship("other")).toBe(true);
    expect(isRelationship("Mother")).toBe(false);
    expect(isRelationship(3)).toBe(false);
  });
});
