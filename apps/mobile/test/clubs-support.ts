/** 046: what the find-a-club and "Who can find us" tests share. */
import type { ClubPage, ClubSummary, LeagueClubsPage, Listing } from "@sm/contracts";
import { act } from "@testing-library/react-native";
import { newApi } from "./_support";
import type { ClubsWorld } from "./fake-api/clubs";
import { aliceMe, c1AsAlice } from "./fixtures";
import type { Flow } from "./sign-up-support";

export const CLUB_ID = "c1000000-0000-4000-8000-000000000001";
export const LEAGUE_ID = "c2000000-0000-4000-8000-000000000002";
export const SEASON_ID = "c3000000-0000-4000-8000-000000000003";
export const CODE_046 = "AbCdEfGhIjKlMnOpQrStUv";

export const summary = (over: Partial<ClubSummary> = {}): ClubSummary => ({
  kind: "org",
  id: CLUB_ID,
  name: "Boerne Chargers",
  city: "Boerne",
  state: "TX",
  sports: ["tackle_football", "cheer"],
  openSeasonCount: 2,
  ...over,
});

export const clubPage = (over: Partial<ClubPage> = {}): ClubPage => ({
  id: CLUB_ID,
  name: "Boerne Chargers",
  city: "Boerne",
  state: "TX",
  sports: ["cheer"],
  seasons: [
    {
      id: SEASON_ID,
      name: "Fall 2027",
      sport: "cheer",
      startDate: "2027-08-03",
      endDate: "2027-11-14",
      closeDate: "2027-07-15",
      feeCents: 15000,
      divisions: [
        {
          id: SEASON_ID,
          name: "Mites",
          basis: "grade",
          rangeFrom: 0,
          rangeTo: 2,
          weightLimitLb: null,
        },
      ],
      code: CODE_046,
    },
  ],
  ...over,
});

export const leaguePage = (clubs: ClubSummary[] = [summary()]): LeagueClubsPage => ({
  id: LEAGUE_ID,
  name: "Hill Country League",
  city: "Kerrville",
  state: "TX",
  sports: ["cheer"],
  clubs,
});

export const listing = (over: Partial<Listing> = {}): Listing => ({
  name: "Boerne Chargers",
  isPublic: false,
  city: null,
  state: null,
  version: null,
  preview: {
    sports: ["cheer"],
    openSeasons: [{ name: "Fall 2027", feeCents: 15000 }],
    publicClubCount: null,
  },
  ...over,
});

export const clubsApi046 = (clubs: ClubsWorld) =>
  newApi({ me: aliceMe, children: [c1AsAlice()], clubs });

/** Past the search's pause after typing, then until the answer is in. */
export async function afterTyping(r: Flow): Promise<void> {
  await act(() => new Promise((done) => setTimeout(done, 350)));
  await r.settle();
}
