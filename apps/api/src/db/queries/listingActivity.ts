/**
 * 046: the changes of a listing audit entry, for the org's and the league's activity. Only what differs is listed; a
 * listing that was never saved (no `before`) counts as private with no town.
 */
interface ListingSide {
  visibility: string | null;
  town: string | null;
}

export function listingSide(payload: Record<string, unknown> | null): ListingSide {
  const town = [payload?.city, payload?.state].filter((v) => typeof v === "string").join(", ");
  return {
    visibility: payload?.isPublic === true ? "public" : "private",
    town: town === "" ? null : town,
  };
}

export function listingChanges(before: ListingSide, after: ListingSide) {
  return (["visibility", "town"] as const)
    .filter((field) => before[field] !== after[field])
    .map((field) => ({ field, before: before[field], after: after[field] }));
}
