import {
  ClubPage,
  ClubSearchResponse,
  LeagueClubsPage,
  Listing,
  type SaveListingRequest,
} from "@sm/contracts";
import { request } from "@/api/client";

const enc = encodeURIComponent;

/** Whose listing: a club's or a league's. The id is the org's or the league's. */
export type ListingOwner = { kind: "org" | "league"; id: string };

const listingPath = ({ kind, id }: ListingOwner) =>
  `/v1/admin/${kind === "org" ? "orgs" : "leagues"}/${enc(id)}/listing`;

/** The 046 endpoints. A 404 on a public page means private or unknown; on a listing it means no permission. */
export const clubsApi = {
  search: (query: string) =>
    request("POST", "/v1/clubs/search", { body: { query }, response: ClubSearchResponse }),
  club: (orgId: string) => request("GET", `/v1/clubs/orgs/${enc(orgId)}`, { response: ClubPage }),
  league: (leagueId: string) =>
    request("GET", `/v1/clubs/leagues/${enc(leagueId)}`, { response: LeagueClubsPage }),
  listing: (owner: ListingOwner) => request("GET", listingPath(owner), { response: Listing }),
  saveListing: (owner: ListingOwner, body: SaveListingRequest) =>
    request("PUT", listingPath(owner), { body, response: Listing }),
};
