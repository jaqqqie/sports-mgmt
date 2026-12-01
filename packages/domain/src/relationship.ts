/** FR-015 list. Mirrors `app.relationship` and the contracts enum. */
export const RELATIONSHIPS = [
  "mother",
  "father",
  "parent",
  "step_parent",
  "grandparent",
  "legal_guardian",
  "other",
] as const;
export type Relationship = (typeof RELATIONSHIPS)[number];

export const RELATIONSHIP_LABELS: Record<Relationship, string> = {
  mother: "Mother",
  father: "Father",
  parent: "Parent",
  step_parent: "Step-parent",
  grandparent: "Grandparent",
  legal_guardian: "Legal guardian",
  other: "Other",
};

/** Shown when the creator left the relationship blank (FR-033). */
export const BLANK_RELATIONSHIP_LABEL = "Guardian";

export function isRelationship(value: unknown): value is Relationship {
  return typeof value === "string" && (RELATIONSHIPS as readonly string[]).includes(value);
}

export function relationshipLabel(value: string | null | undefined): string {
  return isRelationship(value) ? RELATIONSHIP_LABELS[value] : BLANK_RELATIONSHIP_LABEL;
}

/** Options for a picker, in FR-015 order. */
export function relationshipOptions(): { value: Relationship; label: string }[] {
  return RELATIONSHIPS.map((value) => ({ value, label: RELATIONSHIP_LABELS[value] }));
}

export type OptionalRelationship = { ok: true; value: Relationship | null } | { ok: false };

/** The creator's relationship is optional (FR-033): blank, null and undefined mean "not given". */
export function parseOptionalRelationship(input: string | null | undefined): OptionalRelationship {
  if (input === null || input === undefined || input.trim() === "")
    return { ok: true, value: null };
  const v = input.trim();
  return isRelationship(v) ? { ok: true, value: v } : { ok: false };
}
