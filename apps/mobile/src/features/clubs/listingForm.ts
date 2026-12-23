import type { Listing, SaveListingRequest } from "@sm/contracts";
import { LISTING } from "./wording";

/** The 50 states and DC (the database checks the same list). */
export const US_STATES: ReadonlySet<string> = new Set(
  (
    "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO " +
    "MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY"
  ).split(" "),
);

export type ListingValues = { isPublic: boolean; city: string; state: string };
export type ListingErrors = { city?: string | undefined; state?: string | undefined };

export const valuesOf = (l: Listing): ListingValues => ({
  isPublic: l.isPublic,
  city: l.city ?? "",
  state: l.state ?? "",
});

export function validateListing({ isPublic, city, state }: ListingValues): ListingErrors {
  const errors: ListingErrors = {};
  const town = city.trim();
  const code = state.trim().toUpperCase();
  if (town === "" && isPublic) errors.city = LISTING.cityRequired;
  else if (town.length > 60) errors.city = LISTING.cityTooLong;
  if (code === "" && isPublic) errors.state = LISTING.stateRequired;
  else if (code !== "" && !US_STATES.has(code)) errors.state = LISTING.stateInvalid;
  return errors;
}

export const requestOf = (
  { isPublic, city, state }: ListingValues,
  expectedVersion: number | null,
): SaveListingRequest => ({
  isPublic,
  city: city.trim() || null,
  state: state.trim().toUpperCase() || null,
  expectedVersion,
});
